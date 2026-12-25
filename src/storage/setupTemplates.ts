/**
 * Ready-to-run BYOD setup schemas, security rules, and REST API starter templates.
 * Users run these inside their own Supabase, Firebase, Google Cloud, or Node backend.
 */

export const SUPABASE_SETUP_SQL = `-- MizWork Decentralized BYOD Schema for Supabase (PostgreSQL)
-- Run this once in your Supabase Project -> SQL Editor.

create table if not exists public.mizwork_projects (
  id text primary key,
  owner_secret_hash text not null,
  workspace_id text not null default 'ws-1',
  name text not null,
  description text not null default '',
  color text not null default '#6366f1',
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_mizwork_projects_owner
  on public.mizwork_projects (owner_secret_hash, updated_at desc);

create table if not exists public.mizwork_shares (
  token text primary key,
  project_id text not null references public.mizwork_projects(id) on delete cascade,
  owner_secret_hash text not null,
  share_label text,
  permissions jsonb not null,
  passcode_hash text,
  expires_at timestamptz,
  revoked boolean not null default false,
  access_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mizwork_shares_owner_project
  on public.mizwork_shares (owner_secret_hash, project_id, created_at desc);

alter table public.mizwork_projects enable row level security;
alter table public.mizwork_shares enable row level security;

revoke all on table public.mizwork_projects from anon, authenticated;
revoke all on table public.mizwork_shares from anon, authenticated;

-- 1. Health check RPC
create or replace function public.mizwork_ping()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object('ok', true, 'schemaVersion', 1);
$$;

-- 2. Owner: Upsert project (verifies owner_secret_hash if project already exists)
create or replace function public.mizwork_owner_upsert_project(
  p_owner_secret_hash text,
  p_project_id text,
  p_workspace_id text,
  p_name text,
  p_description text,
  p_color text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_owner text;
  v_updated_at timestamptz := now();
begin
  select owner_secret_hash into v_existing_owner
  from public.mizwork_projects
  where id = p_project_id;

  if v_existing_owner is not null and v_existing_owner <> p_owner_secret_hash then
    raise exception 'Unauthorized: owner secret mismatch for project %', p_project_id
      using errcode = '42501';
  end if;

  insert into public.mizwork_projects (
    id, owner_secret_hash, workspace_id, name, description, color, payload, updated_at
  )
  values (
    p_project_id,
    p_owner_secret_hash,
    coalesce(nullif(trim(p_workspace_id), ''), 'ws-1'),
    coalesce(nullif(trim(p_name), ''), 'Untitled Project'),
    coalesce(p_description, ''),
    coalesce(nullif(trim(p_color), ''), '#6366f1'),
    p_payload,
    v_updated_at
  )
  on conflict (id) do update set
    workspace_id = excluded.workspace_id,
    name = excluded.name,
    description = excluded.description,
    color = excluded.color,
    payload = excluded.payload,
    updated_at = v_updated_at
  where public.mizwork_projects.owner_secret_hash = p_owner_secret_hash;

  return jsonb_build_object('ok', true, 'id', p_project_id, 'updatedAt', v_updated_at);
end;
$$;

-- 3. Owner: List own projects
create or replace function public.mizwork_owner_list_projects(
  p_owner_secret_hash text
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'workspaceId', workspace_id,
        'name', name,
        'description', description,
        'color', color,
        'updatedAt', updated_at,
        'payload', payload
      )
      order by updated_at desc
    ),
    '[]'::jsonb
  )
  from public.mizwork_projects
  where owner_secret_hash = p_owner_secret_hash;
$$;

-- 4. Owner: Delete project
create or replace function public.mizwork_owner_delete_project(
  p_owner_secret_hash text,
  p_project_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.mizwork_projects
  where id = p_project_id and owner_secret_hash = p_owner_secret_hash;

  return jsonb_build_object('ok', true);
end;
$$;

-- 5. Owner: Create share link record
create or replace function public.mizwork_owner_create_share(
  p_owner_secret_hash text,
  p_project_id text,
  p_token text,
  p_label text default null,
  p_permissions jsonb default '{}'::jsonb,
  p_passcode_hash text default null,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.mizwork_shares%rowtype;
begin
  if not exists (
    select 1 from public.mizwork_projects
    where id = p_project_id and owner_secret_hash = p_owner_secret_hash
  ) then
    raise exception 'Project not found or unauthorized' using errcode = '42501';
  end if;

  insert into public.mizwork_shares (
    token, project_id, owner_secret_hash, share_label, permissions, passcode_hash, expires_at
  )
  values (
    p_token,
    p_project_id,
    p_owner_secret_hash,
    nullif(trim(coalesce(p_label, '')), ''),
    coalesce(p_permissions, '{}'::jsonb),
    nullif(trim(coalesce(p_passcode_hash, '')), ''),
    p_expires_at
  )
  returning * into v_row;

  return jsonb_build_object(
    'token', v_row.token,
    'projectId', v_row.project_id,
    'shareLabel', v_row.share_label,
    'permissions', v_row.permissions,
    'hasPasscode', (v_row.passcode_hash is not null and length(v_row.passcode_hash) > 0),
    'expiresAt', v_row.expires_at,
    'revoked', v_row.revoked,
    'accessCount', v_row.access_count,
    'createdAt', v_row.created_at,
    'updatedAt', v_row.updated_at
  );
end;
$$;

-- 6. Owner: List shares for a project
create or replace function public.mizwork_owner_list_shares(
  p_owner_secret_hash text,
  p_project_id text
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'token', token,
        'projectId', project_id,
        'shareLabel', share_label,
        'permissions', permissions,
        'hasPasscode', (passcode_hash is not null and length(passcode_hash) > 0),
        'expiresAt', expires_at,
        'revoked', revoked,
        'accessCount', access_count,
        'createdAt', created_at,
        'updatedAt', updated_at
      )
      order by created_at desc
    ),
    '[]'::jsonb
  )
  from public.mizwork_shares
  where owner_secret_hash = p_owner_secret_hash
    and project_id = p_project_id;
$$;

-- 7. Owner: Update permissions, label, passcode, expiry, or revoke/restore share
create or replace function public.mizwork_owner_update_share(
  p_owner_secret_hash text,
  p_token text,
  p_label text default null,
  p_permissions jsonb default null,
  p_passcode_hash text default null,
  p_clear_passcode boolean default false,
  p_expires_at timestamptz default null,
  p_clear_expiry boolean default false,
  p_revoked boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.mizwork_shares%rowtype;
begin
  update public.mizwork_shares
  set
    share_label = case when p_label is not null then nullif(trim(p_label), '') else share_label end,
    permissions = case when p_permissions is not null then p_permissions else permissions end,
    passcode_hash = case
      when coalesce(p_clear_passcode, false) then null
      when p_passcode_hash is not null and length(trim(p_passcode_hash)) > 0 then trim(p_passcode_hash)
      else passcode_hash
    end,
    expires_at = case
      when coalesce(p_clear_expiry, false) then null
      when p_expires_at is not null then p_expires_at
      else expires_at
    end,
    revoked = case when p_revoked is not null then p_revoked else revoked end,
    updated_at = now()
  where token = p_token and owner_secret_hash = p_owner_secret_hash
  returning * into v_row;

  if not found then
    raise exception 'Share link not found or unauthorized' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'token', v_row.token,
    'projectId', v_row.project_id,
    'shareLabel', v_row.share_label,
    'permissions', v_row.permissions,
    'hasPasscode', (v_row.passcode_hash is not null and length(v_row.passcode_hash) > 0),
    'expiresAt', v_row.expires_at,
    'revoked', v_row.revoked,
    'accessCount', v_row.access_count,
    'createdAt', v_row.created_at,
    'updatedAt', v_row.updated_at
  );
end;
$$;

-- 8. Owner: Permanently delete share link
create or replace function public.mizwork_owner_delete_share(
  p_owner_secret_hash text,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.mizwork_shares
  where token = p_token and owner_secret_hash = p_owner_secret_hash;

  return jsonb_build_object('ok', true);
end;
$$;

-- 9. Visitor: Open shared project (enforces revoked, expired, passcode in DB)
create or replace function public.mizwork_open_share(
  p_token text,
  p_passcode_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_share public.mizwork_shares%rowtype;
  v_project public.mizwork_projects%rowtype;
begin
  select * into v_share from public.mizwork_shares where token = p_token;
  if not found then
    return jsonb_build_object(
      'ok', false,
      'status', 'not_found',
      'message', 'This share link does not exist or has been removed.'
    );
  end if;

  select * into v_project from public.mizwork_projects where id = v_share.project_id;
  if not found then
    return jsonb_build_object(
      'ok', false,
      'status', 'not_found',
      'message', 'The underlying project was deleted by the owner.'
    );
  end if;

  if v_share.revoked then
    return jsonb_build_object(
      'ok', false,
      'status', 'revoked',
      'projectName', v_project.name,
      'message', 'Access to this shared project has been revoked by the owner.'
    );
  end if;

  if v_share.expires_at is not null and v_share.expires_at < now() then
    return jsonb_build_object(
      'ok', false,
      'status', 'expired',
      'projectName', v_project.name,
      'expiresAt', v_share.expires_at,
      'message', 'This live share link has expired.'
    );
  end if;

  if v_share.passcode_hash is not null and length(v_share.passcode_hash) > 0 then
    if p_passcode_hash is null or length(trim(p_passcode_hash)) = 0 then
      return jsonb_build_object(
        'ok', false,
        'status', 'passcode_required',
        'projectName', v_project.name,
        'message', 'This shared project is protected by a passcode.'
      );
    end if;

    if v_share.passcode_hash <> trim(p_passcode_hash) then
      return jsonb_build_object(
        'ok', false,
        'status', 'invalid_passcode',
        'projectName', v_project.name,
        'message', 'Incorrect passcode.'
      );
    end if;
  end if;

  update public.mizwork_shares
  set access_count = access_count + 1
  where token = p_token;

  return jsonb_build_object(
    'ok', true,
    'project', v_project.payload,
    'permissions', v_share.permissions,
    'shareLabel', v_share.share_label,
    'sharedAt', v_share.created_at,
    'expiresAt', v_share.expires_at,
    'updatedAt', v_project.updated_at,
    'revoked', false
  );
end;
$$;

-- 10. Visitor: Collaborative write-back (enforced by permissions in DB)
create or replace function public.mizwork_save_shared_project(
  p_token text,
  p_passcode_hash text default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_share public.mizwork_shares%rowtype;
  v_updated_at timestamptz := now();
  v_allow_write boolean := false;
  v_can_mutate boolean := false;
begin
  select * into v_share from public.mizwork_shares where token = p_token;
  if not found then
    return jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Share link not found.');
  end if;

  if v_share.revoked then
    return jsonb_build_object('ok', false, 'status', 'revoked', 'message', 'Access was revoked by the owner.');
  end if;

  if v_share.expires_at is not null and v_share.expires_at < now() then
    return jsonb_build_object('ok', false, 'status', 'expired', 'message', 'This share link has expired.');
  end if;

  if v_share.passcode_hash is not null and length(v_share.passcode_hash) > 0 then
    if p_passcode_hash is null or v_share.passcode_hash <> trim(p_passcode_hash) then
      return jsonb_build_object('ok', false, 'status', 'invalid_passcode', 'message', 'Invalid passcode.');
    end if;
  end if;

  v_allow_write := coalesce((v_share.permissions->>'allowLiveWriteBack')::boolean, false);
  v_can_mutate :=
    coalesce((v_share.permissions->>'allowEditCards')::boolean, false) or
    coalesce((v_share.permissions->>'allowInteractiveCheck')::boolean, false) or
    coalesce((v_share.permissions->>'allowDragAndDrop')::boolean, false);

  if not (v_allow_write and v_can_mutate) then
    return jsonb_build_object(
      'ok', false,
      'status', 'forbidden',
      'message', 'Live write-back is disabled for this share link.'
    );
  end if;

  update public.mizwork_projects
  set
    payload = p_payload,
    name = coalesce(nullif(trim(p_payload->>'name'), ''), name),
    description = coalesce(p_payload->>'description', description),
    color = coalesce(nullif(trim(p_payload->>'color'), ''), color),
    updated_at = v_updated_at
  where id = v_share.project_id;

  return jsonb_build_object('ok', true, 'updatedAt', v_updated_at);
end;
$$;

grant execute on function public.mizwork_ping() to anon, authenticated;
grant execute on function public.mizwork_owner_upsert_project(text, text, text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.mizwork_owner_list_projects(text) to anon, authenticated;
grant execute on function public.mizwork_owner_delete_project(text, text) to anon, authenticated;
grant execute on function public.mizwork_owner_create_share(text, text, text, text, jsonb, text, timestamptz) to anon, authenticated;
grant execute on function public.mizwork_owner_list_shares(text, text) to anon, authenticated;
grant execute on function public.mizwork_owner_update_share(text, text, text, jsonb, text, boolean, timestamptz, boolean, boolean) to anon, authenticated;
grant execute on function public.mizwork_owner_delete_share(text, text) to anon, authenticated;
grant execute on function public.mizwork_open_share(text, text) to anon, authenticated;
grant execute on function public.mizwork_save_shared_project(text, text, jsonb) to anon, authenticated;
`;

export const FIREBASE_RTDB_RULES_JSON = `{
  "rules": {
    ".read": false,
    ".write": false,
    "mizwork": {
      "owners": {
        ".read": false,
        "$ownerHash": {
          ".read": "auth != null || ($ownerHash.length === 64 && $ownerHash.matches(/^[0-9a-f]{64}$/))",
          ".write": "auth != null || ($ownerHash.length === 64 && $ownerHash.matches(/^[0-9a-f]{64}$/))"
        }
      },
      "liveFeeds": {
        ".read": false,
        "$token": {
          ".read": false,
          ".write": "auth != null || (newData.child('_proof').isString() && newData.child('_proof').val().matches(/^[0-9a-f]{64}$/) && (!data.child('_proof').exists() || data.child('_proof').val() === newData.child('_proof').val()))",
          "_proof": {
            ".read": false
          },
          "data": {
            ".read": "auth != null || root.child('mizwork/shares/' + $token + '/revoked').val() !== true",
            ".write": "auth != null || (root.child('mizwork/shares/' + $token + '/revoked').val() !== true && root.child('mizwork/shares/' + $token + '/permissions/allowLiveWriteBack').val() === true && (root.child('mizwork/shares/' + $token + '/permissions/allowEditCards').val() === true || root.child('mizwork/shares/' + $token + '/permissions/allowInteractiveCheck').val() === true || root.child('mizwork/shares/' + $token + '/permissions/allowDragAndDrop').val() === true))"
          }
        }
      },
      "shares": {
        ".read": false,
        "$token": {
          ".read": "auth != null || data.child('revoked').val() !== true",
          ".write": "auth != null || !data.exists()",
          "project": {
            ".write": "auth != null || (root.child('mizwork/shares/' + $token + '/revoked').val() !== true && root.child('mizwork/shares/' + $token + '/permissions/allowLiveWriteBack').val() === true && (root.child('mizwork/shares/' + $token + '/permissions/allowEditCards').val() === true || root.child('mizwork/shares/' + $token + '/permissions/allowInteractiveCheck').val() === true || root.child('mizwork/shares/' + $token + '/permissions/allowDragAndDrop').val() === true))"
          }
        }
      }
    }
  }
}`;

export interface GoogleDriveSetupStep {
  badge: string;
  title: string;
  detail: string;
  actionUrl?: string;
  actionLabel?: string;
}

export const GOOGLE_DRIVE_SETUP_STEPS: GoogleDriveSetupStep[] = [
  {
    badge: 'Project',
    title: 'Open Google Cloud Console',
    detail:
      'Sign in to Google Cloud Console and select or create a free project for your personal MizWork storage.',
    actionUrl: 'https://console.cloud.google.com/',
    actionLabel: 'Open Cloud Console',
  },
  {
    badge: 'Enable API · Once',
    title: 'Enable Google Drive API (Library page)',
    detail:
      'In APIs & Services -> Library, search for "Google Drive API" and click Enable (one-time setup per project before creating credentials).',
    actionUrl: 'https://console.cloud.google.com/apis/library/drive.googleapis.com',
    actionLabel: 'Open Drive API Library',
  },
  {
    badge: 'OAuth Consent',
    title: 'Configure OAuth Consent Screen',
    detail:
      'Under OAuth consent screen (External), add scope https://www.googleapis.com/auth/drive.file and add your Gmail under Test users while in Testing mode.',
    actionUrl: 'https://console.cloud.google.com/apis/credentials/consent',
    actionLabel: 'Open Consent Screen',
  },
  {
    badge: 'For Owner Sign-In',
    title: 'Create OAuth Client ID (Credentials page)',
    detail:
      'Go to APIs & Services -> Credentials -> + Create Credentials -> OAuth client ID (Web application). Add your current MizWork origin under Authorized JavaScript origins, paste the Client ID (...apps.googleusercontent.com) on the left above, then click "Sign in with Google". (Ignore the GOCSPX-... Client Secret.)',
    actionUrl: 'https://console.cloud.google.com/apis/credentials',
    actionLabel: 'Open Credentials Page',
  },
  {
    badge: 'For Live Share Links',
    title: 'Create AIza... API Key (Credentials page)',
    detail:
      'On the same Credentials page, click + Create Credentials -> API key. Copy the key starting with AIza... into "Google Cloud API Key" above. Recommended: edit the key -> API restrictions -> restrict to Google Drive API (if using Website restrictions, allow <your-origin>/*). Finally click Test Connection -> Save & Activate.',
    actionUrl: 'https://console.cloud.google.com/apis/credentials',
    actionLabel: 'Create API Key',
  },
];

export const CUSTOM_API_CONTRACT_SUMMARY = `Required Owner Endpoints (Authorization: Bearer <apiKey>):
  GET    /health
  GET    /projects                      -> { projects: Project[] }
  PUT    /projects/:projectId           -> { ok: true, project }
  DELETE /projects/:projectId           -> { ok: true }
  POST   /shares                        -> CloudShareRecord (or { share })
  GET    /projects/:projectId/shares    -> { shares: CloudShareRecord[] }
  PATCH  /shares/:token                 -> CloudShareRecord (or { share })
  DELETE /shares/:token                 -> { ok: true }

Required Public Visitor Endpoints (No Owner Key):
  POST   /public/shares/:token/open     -> { ok, project, permissions, shareLabel, sharedAt, expiresAt, updatedAt, status?, message? }
  PUT    /public/shares/:token/project  -> { ok, updatedAt, status?, message? }`;

export const CUSTOM_API_STARTER_JS = `// Minimal self-hosted BYOD backend for MizWork (Node 18+ / Express)
// npm install express cors
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

const OWNER_API_KEY = process.env.MIZWORK_API_KEY;
if (!OWNER_API_KEY || OWNER_API_KEY.length < 16) {
  console.error('FATAL: Set MIZWORK_API_KEY environment variable (min 16 chars) before starting.');
  process.exit(1);
}

const projects = new Map(); // Replace with Postgres/MongoDB/SQLite in production
const shares = new Map();
const passcodeAttempts = new Map();

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireOwner(req, res, next) {
  const auth = req.headers.authorization || '';
  if (!safeEqual(auth, 'Bearer ' + OWNER_API_KEY)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

app.get('/health', requireOwner, (_req, res) => {
  res.json({ ok: true, version: 1 });
});

app.get('/projects', requireOwner, (_req, res) => {
  res.json({ projects: Array.from(projects.values()) });
});

app.put('/projects/:id', requireOwner, (req, res) => {
  const project = { ...req.body, id: req.params.id, updatedAt: req.body?.updatedAt || new Date().toISOString() };
  projects.set(req.params.id, project);
  res.json({ ok: true, project });
});

app.delete('/projects/:id', requireOwner, (req, res) => {
  projects.delete(req.params.id);
  for (const [token, s] of shares.entries()) {
    if (s.projectId === req.params.id) shares.delete(token);
  }
  res.json({ ok: true });
});

app.post('/shares', requireOwner, (req, res) => {
  const now = new Date().toISOString();
  const s = { ...req.body, revoked: false, accessCount: 0, createdAt: now, updatedAt: now };
  shares.set(s.token, s);
  const { passcodeHash, ...publicShare } = s;
  res.json({ share: { ...publicShare, hasPasscode: Boolean(passcodeHash) } });
});

app.get('/projects/:id/shares', requireOwner, (req, res) => {
  const list = Array.from(shares.values())
    .filter((s) => s.projectId === req.params.id)
    .map(({ passcodeHash, ...s }) => ({ ...s, hasPasscode: Boolean(passcodeHash) }));
  res.json({ shares: list });
});

app.patch('/shares/:token', requireOwner, (req, res) => {
  const s = shares.get(req.params.token);
  if (!s) return res.status(404).json({ error: 'Share not found' });
  const next = { ...s };
  if (req.body.shareLabel !== undefined) next.shareLabel = req.body.shareLabel || undefined;
  if (req.body.permissions !== undefined) next.permissions = req.body.permissions;
  if (req.body.clearPasscode) delete next.passcodeHash;
  else if (req.body.passcodeHash) next.passcodeHash = req.body.passcodeHash;
  if (req.body.clearExpiry) delete next.expiresAt;
  else if (req.body.expiresAt !== undefined) next.expiresAt = req.body.expiresAt || undefined;
  if (typeof req.body.revoked === 'boolean') next.revoked = req.body.revoked;
  next.updatedAt = new Date().toISOString();
  shares.set(req.params.token, next);
  const { passcodeHash, ...publicShare } = next;
  res.json({ share: { ...publicShare, hasPasscode: Boolean(passcodeHash) } });
});

app.delete('/shares/:token', requireOwner, (req, res) => {
  shares.delete(req.params.token);
  res.json({ ok: true });
});

app.post('/public/shares/:token/open', (req, res) => {
  const s = shares.get(req.params.token);
  if (!s) return res.status(404).json({ ok: false, status: 'not_found', message: 'Share link not found.' });
  const p = projects.get(s.projectId);
  if (!p) return res.status(404).json({ ok: false, status: 'not_found', message: 'Project removed.' });
  if (s.revoked) return res.status(403).json({ ok: false, status: 'revoked', projectName: p.name, message: 'Access revoked by owner.' });
  if (s.expiresAt && Date.now() > Date.parse(s.expiresAt)) {
    return res.status(410).json({ ok: false, status: 'expired', projectName: p.name, expiresAt: s.expiresAt, message: 'Share link expired.' });
  }
  if (s.passcodeHash) {
    const rateKey = (req.ip || 'ip') + ':' + req.params.token;
    const rec = passcodeAttempts.get(rateKey) || { count: 0, lockedUntil: 0 };
    if (rec.lockedUntil > Date.now()) {
      return res.status(429).json({ ok: false, status: 'error', message: 'Too many passcode attempts. Try again later.' });
    }
    const ph = req.body?.passcodeHash;
    if (!ph) return res.status(401).json({ ok: false, status: 'passcode_required', projectName: p.name, message: 'Passcode required.' });
    if (!safeEqual(ph, s.passcodeHash)) {
      rec.count += 1;
      if (rec.count >= 5) rec.lockedUntil = Date.now() + 60_000;
      passcodeAttempts.set(rateKey, rec);
      return res.status(401).json({ ok: false, status: 'invalid_passcode', projectName: p.name, message: 'Incorrect passcode.' });
    }
    passcodeAttempts.delete(rateKey);
  }
  s.accessCount = (s.accessCount || 0) + 1;
  res.json({
    ok: true,
    project: p,
    permissions: s.permissions,
    shareLabel: s.shareLabel,
    sharedAt: s.createdAt,
    expiresAt: s.expiresAt,
    updatedAt: p.updatedAt,
  });
});

app.put('/public/shares/:token/project', (req, res) => {
  const s = shares.get(req.params.token);
  if (!s) return res.status(404).json({ ok: false, status: 'not_found', message: 'Share link not found.' });
  if (s.revoked) return res.status(403).json({ ok: false, status: 'revoked', message: 'Access revoked by owner.' });
  if (s.expiresAt && Date.now() > Date.parse(s.expiresAt)) return res.status(410).json({ ok: false, status: 'expired', message: 'Link expired.' });
  if (s.passcodeHash && !safeEqual(req.body?.passcodeHash, s.passcodeHash)) {
    return res.status(401).json({ ok: false, status: 'invalid_passcode', message: 'Invalid passcode.' });
  }
  const perms = s.permissions || {};
  const allowed = Boolean(perms.allowLiveWriteBack && (perms.allowEditCards || perms.allowInteractiveCheck || perms.allowDragAndDrop));
  if (!allowed) return res.status(403).json({ ok: false, status: 'forbidden', message: 'Write-back disabled.' });
  const updated = { ...req.body.project, id: s.projectId, updatedAt: new Date().toISOString() };
  projects.set(s.projectId, updated);
  res.json({ ok: true, updatedAt: updated.updatedAt });
});

app.listen(8787, () => console.log('MizWork BYOD API running on http://localhost:8787'));
`;
