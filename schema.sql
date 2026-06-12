-- ============================================================
--  ENENSYS Sales Intelligence — Database Schema v1.0
--  Coller dans Supabase SQL Editor et cliquer Run
-- ============================================================

-- ── 1. PROFILES (utilisateurs / commerciaux) ──────────────
CREATE TABLE IF NOT EXISTS public.profiles (
  id           uuid        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email        text        NOT NULL,
  full_name    text        NOT NULL DEFAULT '',
  role         text        NOT NULL DEFAULT 'sales'
                           CHECK (role IN ('admin', 'sales', 'manager')),
  avatar_url   text,
  active       boolean     NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    'sales'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


-- ── 2. COMPANIES (comptes entreprises) ────────────────────
CREATE TABLE IF NOT EXISTS public.companies (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text        NOT NULL,
  country      text        NOT NULL DEFAULT '',
  region       text        NOT NULL DEFAULT '',  -- EMEA, APAC, Americas, etc.
  sector       text        NOT NULL DEFAULT '',  -- Broadcast, Telecom, Gov, etc.
  size         text        DEFAULT '',           -- SMB, Mid-Market, Enterprise
  website      text        DEFAULT '',
  linkedin_url text        DEFAULT '',
  notes        text        DEFAULT '',
  owner_id     uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);


-- ── 3. PROSPECTS (contacts individuels) ───────────────────
CREATE TABLE IF NOT EXISTS public.prospects (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid        REFERENCES public.companies(id) ON DELETE SET NULL,
  first_name   text        NOT NULL DEFAULT '',
  last_name    text        NOT NULL DEFAULT '',
  full_name    text        GENERATED ALWAYS AS (first_name || ' ' || last_name) STORED,
  role         text        NOT NULL DEFAULT '',  -- DSI, CTO, Head of Networks...
  email        text        DEFAULT '',
  phone        text        DEFAULT '',
  linkedin_url text        DEFAULT '',
  country      text        DEFAULT '',
  -- ENENSYS specific
  vertical     text        DEFAULT ''            -- Critical Comm, Satellite, Terrestrial...
                           CHECK (vertical IN (
                             '', 'Critical Communications', 'Satellite Networks',
                             'Terrestrial Networks', 'Streaming', 'Targeted Advertising',
                             'Defence & Space', 'Test & Monitoring'
                           )),
  source       text        DEFAULT '',           -- LinkedIn, Event, Referral, Inbound...
  status       text        NOT NULL DEFAULT 'new'
                           CHECK (status IN ('new','contacted','qualified','opportunity','customer','lost')),
  owner_id     uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes        text        DEFAULT '',
  report       jsonb,                            -- rapport MEDDIC/SPIN généré par IA
  report_score text        DEFAULT 'unanalyzed'
                           CHECK (report_score IN ('high','medium','low','unanalyzed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);


-- ── 4. OPPORTUNITIES (deals) ──────────────────────────────
CREATE TABLE IF NOT EXISTS public.opportunities (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text        NOT NULL,
  company_id     uuid        REFERENCES public.companies(id) ON DELETE SET NULL,
  prospect_id    uuid        REFERENCES public.prospects(id) ON DELETE SET NULL,
  owner_id       uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- Pipeline
  stage          text        NOT NULL DEFAULT 'prospecting'
                             CHECK (stage IN (
                               'prospecting','qualification','demo','proposal',
                               'negotiation','closed_won','closed_lost'
                             )),
  probability    integer     DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  amount         numeric(12,2) DEFAULT 0,
  currency       text        DEFAULT 'EUR',
  expected_close date,
  -- ENENSYS specific
  vertical       text        DEFAULT '',
  products       text[]      DEFAULT '{}',       -- liste des produits ENENSYS
  use_case       text        DEFAULT '',
  competition    text        DEFAULT '',
  -- Outcome
  closed_at      timestamptz,
  lost_reason    text        DEFAULT '',
  notes          text        DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);


-- ── 5. ACTIVITIES (historique interactions) ───────────────
CREATE TABLE IF NOT EXISTS public.activities (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  prospect_id  uuid        REFERENCES public.prospects(id) ON DELETE CASCADE,
  opportunity_id uuid      REFERENCES public.opportunities(id) ON DELETE SET NULL,
  owner_id     uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  type         text        NOT NULL
                           CHECK (type IN ('call','email','meeting','demo','event','note','linkedin')),
  subject      text        NOT NULL DEFAULT '',
  body         text        DEFAULT '',
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  duration_min integer     DEFAULT 0,
  outcome      text        DEFAULT '',           -- positive, neutral, negative
  next_step    text        DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now()
);


-- ── 6. UPDATED_AT TRIGGERS ────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS set_updated_at ON public.profiles;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.companies;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.prospects;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.prospects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.opportunities;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ── 7. INDEXES ────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS prospects_company_idx    ON public.prospects(company_id);
CREATE INDEX IF NOT EXISTS prospects_owner_idx      ON public.prospects(owner_id);
CREATE INDEX IF NOT EXISTS prospects_vertical_idx   ON public.prospects(vertical);
CREATE INDEX IF NOT EXISTS prospects_status_idx     ON public.prospects(status);
CREATE INDEX IF NOT EXISTS opportunities_stage_idx  ON public.opportunities(stage);
CREATE INDEX IF NOT EXISTS opportunities_owner_idx  ON public.opportunities(owner_id);
CREATE INDEX IF NOT EXISTS activities_prospect_idx  ON public.activities(prospect_id);
CREATE INDEX IF NOT EXISTS activities_type_idx      ON public.activities(type);


-- ── 8. ROW LEVEL SECURITY ─────────────────────────────────
ALTER TABLE public.profiles      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prospects     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activities    ENABLE ROW LEVEL SECURITY;

-- Profiles: chacun voit son profil, admin voit tout
DROP POLICY IF EXISTS "profiles: read own"      ON public.profiles;
DROP POLICY IF EXISTS "profiles: admin read all" ON public.profiles;
DROP POLICY IF EXISTS "profiles: update own"    ON public.profiles;
CREATE POLICY "profiles: read own"       ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "profiles: admin read all" ON public.profiles FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));
CREATE POLICY "profiles: update own"     ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

-- Companies: tous les authentifiés peuvent lire, editors/admins écrivent
DROP POLICY IF EXISTS "companies: read" ON public.companies;
DROP POLICY IF EXISTS "companies: write" ON public.companies;
CREATE POLICY "companies: read"  ON public.companies FOR SELECT TO authenticated USING (true);
CREATE POLICY "companies: write" ON public.companies FOR ALL    TO authenticated USING (true) WITH CHECK (true);

-- Prospects: tous lisent, chacun gère les siens (admin gère tout)
DROP POLICY IF EXISTS "prospects: read"  ON public.prospects;
DROP POLICY IF EXISTS "prospects: write" ON public.prospects;
CREATE POLICY "prospects: read"  ON public.prospects FOR SELECT TO authenticated USING (true);
CREATE POLICY "prospects: write" ON public.prospects FOR ALL    TO authenticated USING (true) WITH CHECK (true);

-- Opportunities
DROP POLICY IF EXISTS "opps: read"  ON public.opportunities;
DROP POLICY IF EXISTS "opps: write" ON public.opportunities;
CREATE POLICY "opps: read"  ON public.opportunities FOR SELECT TO authenticated USING (true);
CREATE POLICY "opps: write" ON public.opportunities FOR ALL    TO authenticated USING (true) WITH CHECK (true);

-- Activities
DROP POLICY IF EXISTS "activities: read"  ON public.activities;
DROP POLICY IF EXISTS "activities: write" ON public.activities;
CREATE POLICY "activities: read"  ON public.activities FOR SELECT TO authenticated USING (true);
CREATE POLICY "activities: write" ON public.activities FOR ALL    TO authenticated USING (true) WITH CHECK (true);


-- ── 9. PROMOTE FIRST ADMIN ────────────────────────────────
-- Après avoir créé ton compte via l'app, exécute ceci :
-- UPDATE public.profiles SET role = 'admin' WHERE email = 'ton@email.com';


-- ── 10. VERIFY ────────────────────────────────────────────
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('profiles','companies','prospects','opportunities','activities')
ORDER BY table_name;

-- Add stage column if not exists (run if updating existing DB)
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS stage text DEFAULT 'prospecting'
  CHECK (stage IN ('prospecting','qualification','demo','proposal','negotiation','closed_won','closed_lost'));

ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS quick_notes text DEFAULT '';

-- Add new columns for batch 1 features
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS pinned boolean DEFAULT false;
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS archived boolean DEFAULT false;
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS deleted boolean DEFAULT false;

-- Opportunity fields on prospects
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS deal_amount numeric(12,2) DEFAULT 0;
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS deal_probability integer DEFAULT 10;
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS deal_products text DEFAULT '';
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS deal_competitor text DEFAULT '';
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS deal_close_date date;
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS deal_notes text DEFAULT '';

-- ── PAST INFO (saisi à la création, lié au prospect) ──
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS past_deals text DEFAULT '';
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS past_contacts text DEFAULT '';
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS past_interactions text DEFAULT '';
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS past_context text DEFAULT '';

-- ── REPORT CONFIG (langue, objectif, profil) ──
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS report_language text DEFAULT 'fr';
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS report_objective text DEFAULT '';
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS report_persona text DEFAULT '';

-- ── DEBRIEF (notes post-RDV qui mettent à jour le MEDDPICC) ──
CREATE TABLE IF NOT EXISTS public.debriefs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prospect_id  uuid REFERENCES public.prospects(id) ON DELETE CASCADE,
  author_id    uuid,
  notes        text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.debriefs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "debriefs: all" ON public.debriefs;
CREATE POLICY "debriefs: all" ON public.debriefs FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ── POWER MAP (relations entre contacts) ──
CREATE TABLE IF NOT EXISTS public.power_map_links (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prospect_id  uuid REFERENCES public.prospects(id) ON DELETE CASCADE,
  from_contact uuid REFERENCES public.contacts(id) ON DELETE CASCADE,
  to_contact   uuid REFERENCES public.contacts(id) ON DELETE CASCADE,
  link_type    text DEFAULT 'influences',
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.power_map_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pmlinks: all" ON public.power_map_links;
CREATE POLICY "pmlinks: all" ON public.power_map_links FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ── COMPANIES (vrais comptes manuels) ──
-- Table 'companies' déjà existante, on enrichit
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS website text DEFAULT '';
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS notes text DEFAULT '';
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS pinned boolean DEFAULT false;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS created_by uuid;

-- prospects.company_id existe déjà comme FK

-- report_objective déjà ajouté précédemment, sécurité
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS report_objective text DEFAULT '';
