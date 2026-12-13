-- 1) leads: l'app inserisce solo da /api/leads con la service role key → l'insert anonimo serve solo allo spam
drop policy if exists "Anon can insert leads" on public.leads;

-- 2) Indice full-text su cig.oggetto_gara: mai usato (la ricerca usa ilike + indici trigram), 18 MB
drop index if exists public.idx_cig_oggetto_gara;

-- 3) notify_unauthorized_deploy: la chiave Resend non sta più in chiaro nel codice della funzione,
--    ma nel Vault di Supabase con nome 'resend_api_key'. Senza secret l'email viene saltata.
--    I campi arrivano da telemetry_pings (insert anonimo): escape HTML prima dell'email.
create or replace function public.notify_unauthorized_deploy()
 returns trigger
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  allowed_patterns text[] := array['tender-ai-db.vercel.app', 'localhost', 'unknown'];
  -- hostname null → come 'unknown' (consentito)
  is_allowed boolean := coalesce(NEW.hostname = any(allowed_patterns)
                        or NEW.hostname like '%giacomo-maranis-projects.vercel.app', true);
  api_key text;
begin
  if is_allowed then
    return NEW;
  end if;

  select decrypted_secret into api_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if api_key is null then
    raise warning 'notify_unauthorized_deploy: secret resend_api_key mancante nel Vault, email non inviata';
    return NEW;
  end if;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    body := json_build_object(
      'from', 'ANAC-DB Alert <onboarding@resend.dev>',
      'to', array['ing.giacomo.marani@gmail.com'],
      'subject', '[ANAC-DB-codex] Deploy non autorizzato: ' || left(NEW.hostname, 200),
      'html', '<h2>Deploy non autorizzato rilevato</h2>' ||
              '<p><strong>Hostname:</strong> ' || replace(replace(replace(NEW.hostname, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</p>' ||
              '<p><strong>Watermark:</strong> ' || replace(replace(replace(coalesce(NEW.watermark, 'N/A'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</p>' ||
              '<p><strong>Versione:</strong> ' || replace(replace(replace(coalesce(NEW.version, 'N/A'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</p>' ||
              '<p><strong>Data:</strong> ' || NEW.received_at::text || '</p>' ||
              '<hr/>' ||
              '<p>Qualcuno ha deployato il codice ANAC-DB-codex su un dominio non autorizzato.</p>' ||
              '<p>Verifica se rispetta la licenza AGPL-3.0.</p>'
    )::jsonb,
    headers := json_build_object(
      'Authorization', 'Bearer ' || api_key,
      'Content-Type', 'application/json'
    )::jsonb
  );

  return NEW;
end;
$function$;

-- create or replace mantiene i grant, ma per sicurezza:
revoke execute on function public.notify_unauthorized_deploy() from public, anon, authenticated;
