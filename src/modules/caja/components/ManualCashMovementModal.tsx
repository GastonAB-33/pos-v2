import { useEffect, useState } from "react";
import { ArrowLeftRight, AlertCircle, RefreshCw } from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useTenant } from "@/features/tenant/hooks/useTenant";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { useCashStore, defaultCashSettings } from "@/modules/caja/store/cash.store";
import { auditService } from "@/services/audit.service";
import { bankAccountMovementsService } from "@/services/bank-account-movements.service";
import { bankAccountsService } from "@/services/bank-accounts.service";
import { cashService } from "@/services/cash.service";
import { normalizePaymentMethodCode, paymentMethodsService } from "@/services/payment-methods.service";
import { settingsService } from "@/services/settings.service";
import { CashMovementForm } from "@/modules/caja/components/CashMovementForm";
import { usePermissions } from "@/features/auth/hooks/usePermissions";
import { useToast } from "@/components/ui/useToast";
import type { CashMovementValues } from "@/modules/caja/schemas/cash.schemas";
import type { BankAccount, CashSession, CashSettings, PaymentMethod } from "@/types/entities";

export interface ManualCashMovementModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultMode?: "income" | "expense";
  onSuccess?: () => void;
  // Optional external overrides
  paymentMethods?: PaymentMethod[];
  bankAccounts?: BankAccount[];
  canWrite?: boolean;
}

const ManualCashMovementModalDialog = ({
  isOpen,
  onClose,
  defaultMode = "expense",
  onSuccess,
  paymentMethods: propPaymentMethods,
  bankAccounts: propBankAccounts,
  canWrite: propCanWrite,
}: ManualCashMovementModalProps) => {
  const { tenantId } = useTenant();
  const userId = useAuthStore((s) => s.user?.id) ?? null;
  const { canWrite: checkPermission } = usePermissions();
  const toast = useToast();

  const [tab, setTab] = useState<"income" | "expense">(defaultMode);
  const [currentSession, setCurrentSession] = useState<CashSession | null>(null);
  const [modulePaymentMethods, setModulePaymentMethods] = useState<PaymentMethod[]>([]);
  const [moduleBankAccounts, setModuleBankAccounts] = useState<BankAccount[]>([]);
  const [cashSettings, setCashSettings] = useState<CashSettings>(defaultCashSettings);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setTab(defaultMode);
    }
  }, [isOpen, defaultMode]);

  // Carga ultra-liviana (solo sesión abierta + medios de pago + bancos + config, o memoria del store si ya existe)
  useEffect(() => {
    if (!isOpen || !tenantId) return;
    let active = true;

    const cached = useCashStore.getState();
    if (cached.loadedTenantId === tenantId && cached.sessions.length > 0) {
      const userSession = userId
        ? cached.sessions.find((s) => s.status === "open" && s.opened_by_user_id === userId)
        : null;
      const openSession = userSession ?? cached.sessions.find((s) => s.status === "open") ?? null;
      setCurrentSession(openSession);
      setModulePaymentMethods(cached.paymentMethods);
      setModuleBankAccounts(cached.bankAccounts);
      setCashSettings(cached.cashSettings);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    Promise.all([
      userId
        ? cashService
            .getOpenSessionByUser(tenantId, userId)
            .then((s) => s ?? cashService.getOpenSession(tenantId))
        : cashService.getOpenSession(tenantId),
      propPaymentMethods
        ? Promise.resolve(propPaymentMethods)
        : paymentMethodsService.getAllByTenant(tenantId).catch(() => []),
      propBankAccounts
        ? Promise.resolve(propBankAccounts)
        : bankAccountsService.getActiveByTenant(tenantId).catch(() => []),
      settingsService.getByTenant(tenantId).catch(() => null),
    ])
      .then(([session, methods, banks, settings]) => {
        if (!active) return;
        setCurrentSession(session);
        setModulePaymentMethods(methods);
        setModuleBankAccounts(banks);
        if (settings?.caja) setCashSettings(settings.caja);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, tenantId, userId, propPaymentMethods, propBankAccounts]);

  const paymentMethods = propPaymentMethods ?? modulePaymentMethods;
  const bankAccounts = propBankAccounts ?? moduleBankAccounts;
  const canWrite = propCanWrite ?? checkPermission("caja_movimientos_manuales");

  const handleModeToggle = (next: "income" | "expense") => {
    setTab(next);
  };

  const handleSubmit = async (values: CashMovementValues) => {
    if (!canWrite) {
      toast.error("No posees permisos para registrar movimientos manuales de caja");
      return;
    }
    if (!tenantId || !currentSession || !userId) {
      toast.error("No hay una caja abierta o usuario válido para registrar el movimiento");
      return;
    }
    if (cashSettings.require_notes_on_manual_movements && !values.notes?.trim()) {
      toast.error("La observación es obligatoria en movimientos manuales");
      return;
    }

    setIsSubmitting(true);
    try {
      const isTransfer = values.paymentType === "transfer" || Boolean(values.bankAccountId);
      const selectedBank =
        isTransfer && values.bankAccountId
          ? bankAccounts.find((b) => b.id === values.bankAccountId)
          : null;

      if (tab === "income") {
        if (isTransfer && !selectedBank && bankAccounts.length > 0) {
          toast.error("Seleccioná la cuenta bancaria de destino");
          return;
        }

        let paymentMethod = values.paymentMethodId
          ? paymentMethods.find((method) => method.id === values.paymentMethodId)
          : null;
        if (!paymentMethod) {
          paymentMethod =
            paymentMethods.find(
              (m) => normalizePaymentMethodCode(m.code) === (isTransfer ? "transfer" : "cash")
            ) || null;
        }
        const paymentMethodCode = isTransfer
          ? "transfer"
          : (paymentMethod ? paymentMethod.code.trim().toLowerCase() : "cash") || "manual_income";

        let noteText = values.notes?.trim() || "";
        if (isTransfer && selectedBank && !noteText) {
          const bankDetails = `${selectedBank.bank_name}${selectedBank.alias ? ` (${selectedBank.alias})` : ""}${
            values.voucherNumber?.trim() ? ` - Comp: ${values.voucherNumber.trim()}` : ""
          }`;
          noteText = `Ingreso por transferencia: ${bankDetails}`;
        } else if (!noteText && paymentMethod) {
          noteText = `Ingreso manual - ${paymentMethod.name}`;
        }

        const movement = await cashService.createMovement(tenantId, {
          cash_session_id: currentSession.id,
          movement_type: "income",
          amount: values.amount,
          currency_code: "ARS",
          reference_type: paymentMethodCode,
          reference_id: isTransfer ? selectedBank?.id || null : paymentMethod?.id || null,
          notes: noteText || null,
          created_by: userId,
        });

        if (isTransfer && selectedBank) {
          await bankAccountMovementsService
            .createMovement(tenantId, {
              bank_account_id: selectedBank.id,
              type: "income",
              origin_type: "manual_income",
              concept: values.notes?.trim() || `Ingreso manual a cuenta (${selectedBank.bank_name})`,
              amount: values.amount,
              reference_id: movement.id,
              voucher_number: values.voucherNumber?.trim() || null,
              notes: `Ingreso de caja turno #${currentSession.id.slice(-6)}`,
              created_by: userId,
            })
            .catch((e) => console.error("Error al registrar ingreso en cuenta bancaria:", e));
        }

        await auditService.createSafe(tenantId, {
          user_id: userId,
          module: "caja",
          action: "income",
          entity_type: "cash_movement",
          entity_id: movement.id,
          description: isTransfer
            ? `Ingreso manual por transferencia (${selectedBank?.bank_name || "Banco"})`
            : `Ingreso manual de caja (${paymentMethod?.name || "Efectivo"})`,
          metadata: {
            cash_session_id: currentSession.id,
            amount: values.amount,
            payment_method_id: paymentMethod?.id || null,
            payment_method_code: paymentMethodCode,
            bank_account_id: selectedBank?.id || null,
            voucher_number: values.voucherNumber?.trim() || null,
            notes: values.notes?.trim() || null,
          },
        });

        toast.success("Ingreso registrado en caja diaria");
      } else {
        const isExpenseTransfer = values.paymentType === "transfer";
        const expenseBank =
          isExpenseTransfer && values.bankAccountId
            ? bankAccounts.find((b) => b.id === values.bankAccountId)
            : null;
        if (isExpenseTransfer && !expenseBank) {
          toast.error("Seleccioná la cuenta bancaria de débito");
          return;
        }

        const referenceType = isExpenseTransfer ? "transfer" : "cash";
        const referenceId = isExpenseTransfer ? expenseBank!.id : null;
        let noteText = values.notes?.trim() || "";
        if (isExpenseTransfer && expenseBank && !noteText) {
          const bankDetails = `${expenseBank.bank_name}${expenseBank.alias ? ` (${expenseBank.alias})` : ""}${
            values.voucherNumber?.trim() ? ` - Comp: ${values.voucherNumber.trim()}` : ""
          }`;
          noteText = `Egreso por transferencia: ${bankDetails}`;
        }

        const movement = await cashService.createMovement(tenantId, {
          cash_session_id: currentSession.id,
          movement_type: "expense",
          amount: values.amount,
          currency_code: "ARS",
          reference_type: referenceType,
          reference_id: referenceId,
          notes: noteText || null,
          created_by: userId,
        });

        if (isExpenseTransfer && expenseBank) {
          await bankAccountMovementsService
            .createMovement(tenantId, {
              bank_account_id: expenseBank.id,
              type: "expense",
              origin_type: "manual_expense",
              concept: values.notes?.trim() || `Egreso manual desde caja (${expenseBank.bank_name})`,
              amount: values.amount,
              reference_id: movement.id,
              voucher_number: values.voucherNumber?.trim() || null,
              notes: `Egreso de caja turno #${currentSession.id.slice(-6)}`,
              created_by: userId,
            })
            .catch((e) => console.error("Error al registrar egreso en cuenta bancaria:", e));
        }

        await auditService.createSafe(tenantId, {
          user_id: userId,
          module: "caja",
          action: "expense",
          entity_type: "cash_movement",
          entity_id: movement.id,
          description: isExpenseTransfer
            ? `Egreso manual por transferencia (${expenseBank?.bank_name})`
            : "Egreso manual de caja (Efectivo)",
          metadata: {
            cash_session_id: currentSession.id,
            amount: values.amount,
            payment_type: referenceType,
            bank_account_id: referenceId,
            bank_name: expenseBank?.bank_name ?? null,
            voucher_number: values.voucherNumber?.trim() || null,
            notes: values.notes?.trim() || null,
          },
        });

        toast.success("Egreso registrado en caja diaria");
      }

      if (useCashStore.getState().loadedTenantId === tenantId) {
        void useCashStore.getState().loadCashData(tenantId, true);
      }
      onSuccess?.();
      onClose();
    } catch {
      toast.error(
        tab === "income"
          ? "No se pudo registrar el ingreso en caja diaria"
          : "No se pudo registrar el egreso en caja diaria"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-4">
      <div className="w-full max-w-lg flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <header className="shrink-0 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/60">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Movimiento Manual de Caja
            </h3>
          </div>
          <ModalCloseButton onClick={onClose} />
        </header>

        {/* Selector de Pestañas Ingreso / Egreso */}
        <div className="shrink-0 px-4 pt-2.5 pb-1">
          <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => handleModeToggle("income")}
              className={`h-7 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                tab === "income"
                  ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <span>+ Ingreso</span>
              <kbd className="hidden sm:inline-block text-[10px] px-1 py-0.2 rounded font-mono font-medium opacity-60 border border-current">
                F2
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => handleModeToggle("expense")}
              className={`h-7 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                tab === "expense"
                  ? "bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <span>- Retiro / Egreso</span>
              <kbd className="hidden sm:inline-block text-[10px] px-1 py-0.2 rounded font-mono font-medium opacity-60 border border-current">
                F2
              </kbd>
            </button>
          </div>
        </div>

        {/* Contenido sin scroll */}
        <div className="px-4 pb-4 pt-2">
          {isLoading && !currentSession ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs">
              <RefreshCw className="h-5 w-5 animate-spin text-brand-600 dark:text-brand-400" />
              <span>Verificando estado de la caja diaria...</span>
            </div>
          ) : !currentSession ? (
            <div className="p-4 my-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-center space-y-2">
              <AlertCircle className="h-6 w-6 text-amber-600 dark:text-amber-400 mx-auto" />
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                No hay una caja diaria abierta
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-300 max-w-sm mx-auto">
                Para registrar egresos o movimientos manuales primero debes tener una caja diaria iniciada.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="ui-btn-ghost text-xs px-3 py-1 cursor-pointer"
                >
                  Entendido
                </button>
              </div>
            </div>
          ) : (
            <CashMovementForm
              mode={tab}
              paymentMethods={paymentMethods}
              bankAccounts={bankAccounts}
              canWrite={canWrite}
              disabled={isSubmitting}
              onSubmit={handleSubmit}
              onSuccess={() => {
                onSuccess?.();
                onClose();
              }}
              onCancel={onClose}
              onToggleMode={handleModeToggle}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export const ManualCashMovementModal = (props: ManualCashMovementModalProps) => {
  if (!props.isOpen) return null;
  return <ManualCashMovementModalDialog {...props} />;
};
