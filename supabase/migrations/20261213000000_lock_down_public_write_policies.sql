-- Chiude le scritture aperte alla chiave pubblica (anon) e agli utenti autenticati.
-- Tutte le scritture dell'app passano dalla service role key (sync, cron, API server), che ignora RLS.
-- Le policy di lettura pubblica restano invariate.

-- ita_tenders: policy ALL a "public" con using/check true → chiunque poteva modificare/cancellare
drop policy if exists cato_tenders_service_write on public.ita_tenders;

-- aggiudicatari / partecipanti: nonostante il nome, erano aperte a "public"
drop policy if exists "Solo service role per inserimento aggiudicatari" on public.aggiudicatari;
drop policy if exists "Solo service role per aggiornamento aggiudicatari" on public.aggiudicatari;
drop policy if exists "Solo service role per inserimento partecipanti" on public.partecipanti;
drop policy if exists "Solo service role per aggiornamento partecipanti" on public.partecipanti;

-- cig: scrittura per qualunque utente autenticato
drop policy if exists "Allow insert" on public.cig;
drop policy if exists "Allow update" on public.cig;

-- Funzione trigger SECURITY DEFINER esposta via /rest/v1/rpc: resta attiva come trigger
revoke execute on function public.notify_unauthorized_deploy() from public, anon, authenticated;
alter function public.notify_unauthorized_deploy() set search_path = '';
alter function public.update_updated_at_column() set search_path = '';

-- ─── Rollback (solo se qualcosa smette di funzionare) ────────────────────────
-- create policy cato_tenders_service_write on public.ita_tenders for all to public using (true) with check (true);
-- create policy "Solo service role per inserimento aggiudicatari" on public.aggiudicatari for insert to public with check (true);
-- create policy "Solo service role per aggiornamento aggiudicatari" on public.aggiudicatari for update to public using (true);
-- create policy "Solo service role per inserimento partecipanti" on public.partecipanti for insert to public with check (true);
-- create policy "Solo service role per aggiornamento partecipanti" on public.partecipanti for update to public using (true);
-- create policy "Allow insert" on public.cig for insert to authenticated with check (true);
-- create policy "Allow update" on public.cig for update to authenticated using (true) with check (true);
-- grant execute on function public.notify_unauthorized_deploy() to public, anon, authenticated;
-- alter function public.notify_unauthorized_deploy() reset search_path;
-- alter function public.update_updated_at_column() reset search_path;
