-- The voice agent let one person make 20 requests a minute, set when a spoken
-- turn was about two. Measured on the real model on 2026-12-22, a spoken line
-- is four or five (hear it, two or three model steps, say the reply), so a
-- person walking a floor hit the limit after about four lines and had to wait.
-- 60 a minute is about 12 spoken lines. The monthly request and cost caps are
-- unchanged and still bound what one person can spend.
CREATE OR REPLACE FUNCTION public.reserve_survey_agent_request(
  p_user_id uuid,
  p_request_cap integer,
  p_cost_cap_micros bigint
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_request_cap < 1 OR p_cost_cap_micros < 1 THEN
    RETURN false;
  END IF;
  INSERT INTO public.survey_agent_usage AS u (user_id, month, requests, minute_start, minute_requests)
  VALUES (p_user_id, date_trunc('month', now())::date, 1, now(), 1)
  ON CONFLICT (user_id, month) DO UPDATE SET
    requests = u.requests + 1,
    minute_start = CASE WHEN u.minute_start > now() - interval '1 minute' THEN u.minute_start ELSE now() END,
    minute_requests = CASE WHEN u.minute_start > now() - interval '1 minute' THEN u.minute_requests + 1 ELSE 1 END,
    updated_at = now()
  WHERE u.requests < p_request_cap
    AND u.cost_micros < p_cost_cap_micros
    AND (u.minute_start IS NULL OR u.minute_start <= now() - interval '1 minute' OR u.minute_requests < 60);
  RETURN found;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_survey_agent_request(uuid, integer, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_survey_agent_request(uuid, integer, bigint) TO service_role;
