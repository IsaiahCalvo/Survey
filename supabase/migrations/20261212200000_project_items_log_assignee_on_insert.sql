-- An issue made offline and then assigned is sent as one insert with
-- assignee_id already set. The activity log only recorded 'created' on
-- insert, so the assign-email endpoint (item-assign-email) saw no assignee
-- event and refused the send as no-change. Log the assignment on insert too.
CREATE OR REPLACE FUNCTION public.project_items_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action, to_value)
         VALUES (NEW.id, NEW.project_id, v_actor, 'created', NEW.title);
    IF NEW.assignee_id IS NOT NULL THEN
      INSERT INTO public.project_item_events (item_id, project_id, actor_id, action, from_value, to_value)
           VALUES (NEW.id, NEW.project_id, v_actor, 'assignee', NULL, NEW.assignee_id::text);
    END IF;
    RETURN NEW;
  END IF;
  -- Naming a new item is part of making it, not a change to log.
  IF NEW.title IS DISTINCT FROM OLD.title AND OLD.title <> '' THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action, from_value, to_value)
         VALUES (NEW.id, NEW.project_id, v_actor, 'title', OLD.title, NEW.title);
  END IF;
  IF NEW.description IS DISTINCT FROM OLD.description THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action)
         VALUES (NEW.id, NEW.project_id, v_actor, 'description');
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action, from_value, to_value)
         VALUES (NEW.id, NEW.project_id, v_actor, 'status', OLD.status, NEW.status);
  END IF;
  IF NEW.assignee_id IS DISTINCT FROM OLD.assignee_id THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action, from_value, to_value)
         VALUES (NEW.id, NEW.project_id, v_actor, 'assignee', OLD.assignee_id::text, NEW.assignee_id::text);
  END IF;
  IF NEW.due_date IS DISTINCT FROM OLD.due_date THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action, from_value, to_value)
         VALUES (NEW.id, NEW.project_id, v_actor, 'due', OLD.due_date::text, NEW.due_date::text);
  END IF;
  IF NEW.tags IS DISTINCT FROM OLD.tags THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action, from_value, to_value)
         VALUES (NEW.id, NEW.project_id, v_actor, 'tags', array_to_string(OLD.tags, ', '), array_to_string(NEW.tags, ', '));
  END IF;
  IF NEW.links IS DISTINCT FROM OLD.links THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action, from_value, to_value)
         VALUES (NEW.id, NEW.project_id, v_actor, 'links', jsonb_array_length(OLD.links)::text, jsonb_array_length(NEW.links)::text);
  END IF;
  IF NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
    INSERT INTO public.project_item_events (item_id, project_id, actor_id, action)
         VALUES (NEW.id, NEW.project_id, v_actor, CASE WHEN NEW.archived_at IS NULL THEN 'unarchived' ELSE 'archived' END);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.project_items_log() FROM PUBLIC;
