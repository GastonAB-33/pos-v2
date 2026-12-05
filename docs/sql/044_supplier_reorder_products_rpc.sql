-- ============================================================================
-- 044: RPC liviana para obtener el catálogo histórico de un proveedor (1 fila/producto)
-- Minimiza el egress de Supabase al evitar descargar miles de purchase_items repetidos.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_purchases_tenant_supplier_created
  ON public.purchases (tenant_id, supplier_id, created_at DESC);

DROP FUNCTION IF EXISTS public.get_supplier_reorder_products(uuid, uuid);

CREATE OR REPLACE FUNCTION public.get_supplier_reorder_products(
  p_tenant_id text,
  p_supplier_id text
)
RETURNS TABLE (
  product_id text,
  last_qty numeric,
  last_cost numeric,
  last_date timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT DISTINCT ON (pi.product_id)
    pi.product_id,
    pi.quantity AS last_qty,
    pi.unit_cost AS last_cost,
    COALESCE(NULLIF(p.issue_date::text, '')::timestamptz, p.created_at) AS last_date
  FROM public.purchase_items pi
  INNER JOIN public.purchases p
    ON p.id = pi.purchase_id
   AND p.tenant_id = pi.tenant_id
  WHERE pi.tenant_id = p_tenant_id
    AND p.tenant_id = p_tenant_id
    AND p.supplier_id = p_supplier_id
    AND p.status <> 'cancelled'
    AND pi.product_id IS NOT NULL
  ORDER BY
    pi.product_id,
    COALESCE(NULLIF(p.issue_date::text, '')::timestamptz, p.created_at) DESC,
    pi.created_at DESC;
$$;

GRANT EXECUTE ON FUNCTION public.get_supplier_reorder_products(text, text) TO authenticated;
