-- The only legacy inventory standard was the Apapacho Parrot standard.
-- Move that exact shared row, preserving its entire payload, revision and audit.
-- Never merge two records or select a creator's copy.
DO $bar_inventory_property$
BEGIN
  LOCK TABLE public.houseos_shared_documents IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM public.houseos_shared_documents WHERE scope='bar-inventory-standard') THEN
    IF EXISTS (SELECT 1 FROM public.houseos_shared_documents WHERE scope='bar-inventory-standard:8335835769864192') THEN
      RAISE EXCEPTION 'Conflicting Apapacho inventory standards: explicit reconciliation required';
    END IF;
    UPDATE public.houseos_shared_documents
      SET scope='bar-inventory-standard:8335835769864192'
      WHERE scope='bar-inventory-standard';
  END IF;
END
$bar_inventory_property$;
