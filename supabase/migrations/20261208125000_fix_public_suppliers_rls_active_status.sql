-- Allow both 'approved' and 'active' suppliers to be publicly viewable
-- Fixes products falling back to 'NewKet Shop' when supplier status is 'active'
DROP POLICY IF EXISTS "Public approved suppliers are viewable" ON public.users;

CREATE POLICY "Public approved suppliers are viewable"
ON public.users
FOR SELECT
TO anon, authenticated
USING (
  role = 'supplier'::text
  AND status = ANY (ARRAY['approved'::text, 'active'::text])
);
