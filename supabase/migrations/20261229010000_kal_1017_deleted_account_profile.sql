-- KAL-1017: deleting an account left the person's name and email behind.
-- handle_new_user copies every sign-up into public.users, but that table has no
-- foreign key to auth.users, so its row outlived the account, while the apps
-- say the account and its data are removed. The row now goes with the account.
-- Rows left by accounts deleted before this are not touched here.
CREATE OR REPLACE FUNCTION public.handle_deleted_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  DELETE FROM public.users WHERE id = OLD.id;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.handle_deleted_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_deleted ON auth.users;
CREATE TRIGGER on_auth_user_deleted
  AFTER DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_deleted_user();
