import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { GridFSBucket, MongoClient } from 'mongodb';
import type { Collection, Db } from 'mongodb';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import type {
  CommunityLink,
  ModItem,
  SiteSettings,
  StatsData,
  UserDevice,
  ZipPackageMeta,
} from './src/types/mod.ts';
import {
  MAX_ZIP_UPLOAD_BYTES,
  buildZipArchive,
  createEmptyDeviceLedger,
  ensureDeviceLedger,
  findZipEocd,
  formatFileSize,
  isSafeHttpUrl,
  isZipMagicBytes,
  parseCentralDirectoryEntries,
  recordUniqueDeviceModAction,
  recordUniqueDeviceVisit,
  sanitizeZipFilename,
  validateModInput,
} from './src/utils/modUtils.ts';
import type { ZipBuildEntry } from './src/utils/modUtils.ts';

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const requestedUploadsDir = process.env.UPLOADS_DIR?.trim()
  ? path.resolve(process.env.UPLOADS_DIR.trim())
  : path.resolve(ROOT_DIR, 'uploads');

function resolveWritableUploadsDir(preferred: string): string {
  try {
    fs.mkdirSync(preferred, { recursive: true });
    return preferred;
  } catch (err) {
    const fallback = path.resolve(ROOT_DIR, 'uploads');
    console.warn(
      `UPLOADS_DIR "${preferred}" is not writable (${err instanceof Error ? err.message : err}); falling back to "${fallback}".`
    );
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

const DB_PATH = path.resolve(DATA_DIR, 'db.json');
const CREDENTIALS_PATH = path.resolve(DATA_DIR, 'credentials.json');
const LEGACY_ADMIN_PATH = path.resolve(DATA_DIR, 'admin.json');

fs.mkdirSync(DATA_DIR, { recursive: true });
const UPLOADS_DIR = resolveWritableUploadsDir(requestedUploadsDir);

type AuthRole = 'admin' | 'owner';

interface CredentialRecord {
  email: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

interface CredentialsFile {
  admin?: CredentialRecord;
  owner?: CredentialRecord;
}

interface DatabaseSchema {
  settings: SiteSettings;
  mods: ModItem[];
  stats: StatsData;
  users: UserDevice[];
}

interface SessionPayload {
  jti: string;
  email: string;
  role: AuthRole;
  exp: number;
}

function resolveTokenSecret(): string {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0) {
    return process.env.JWT_SECRET.trim();
  }
  const secretPath = path.resolve(DATA_DIR, '.token_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const TOKEN_SECRET = resolveTokenSecret();

const revokedTokens = new Set<string>();
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let mongoStateColl: Collection<{ _id: string; data: DatabaseSchema }> | null = null;
let mongoCredsColl: Collection<{ _id: string; data: CredentialsFile }> | null = null;
let mongoGridFs: GridFSBucket | null = null;
let dbBackend: 'mongodb' | 'local' = 'local';

function createInitialDatabase(): DatabaseSchema {
  return {
    settings: {
      maintenance: false,
      registrationOpen: true,
      downloadsEnabled: true,
      adminPanelEnabled: true,
      announcement: '',
      logoText: 'LMOD-FREE',
      heroTitle: 'Download The Best Game Mods Instantly',
      heroSubtitle:
        'Discover, download, and manage verified .zip game mod packages for your favorite titles.',
      loaderTitle: 'Welcome to LMOD-FREE',
      loaderSubtitle: 'Your DarkRed Terminal destination for verified .zip game mods',
      loaderImage: '',
      safePromise:
        "Every mod on LMOD-FREE is made or reviewed by Loch's team before it goes online. They are safe to use: no virus, no malware, no spyware, and nothing that steals your data. Our mods never ask for your passwords, your bank details or any payment.",
      safeRules:
        'Download only from this website or our official Telegram channels.\nNever type your game, Google or Telegram password into a mod menu.\nDon\'t download "the same mod" from random links or videos.\nUse mods in online games at your own risk. A game can ban accounts.',
      categories: [
        { id: 'action', name: 'Action', icon: 'fa-bolt' },
        { id: 'racing', name: 'Racing', icon: 'fa-car' },
        { id: 'rpg', name: 'RPG / Fantasy', icon: 'fa-dragon' },
      ],
      communityLinks: [
        {
          id: '1',
          name: 'Mods Channel',
          url: 'https://t.me/ChiefMods',
          icon: 'fa-telegram',
          color: '#dc2626',
          image: '',
        },
        {
          id: '2',
          name: 'YouTube Showcase',
          url: 'https://youtube.com/@lmod',
          icon: 'fa-youtube',
          color: '#ef4444',
          image: '',
        },
      ],
    },
    mods: [],
    stats: {
      visits: 0,
      global_downloads: 0,
      global_loves: 0,
      global_ratings: 0,
      total_users: 0,
      resetEpoch: 1,
      mods: {},
      logs: [],
      deviceLedger: createEmptyDeviceLedger(),
    },
    users: [],
  };
}

function normalizeDatabase(raw: DatabaseSchema): DatabaseSchema {
  if (!raw.stats) {
    raw.stats = {
      visits: 0,
      global_downloads: 0,
      global_loves: 0,
      global_ratings: 0,
      total_users: 0,
      resetEpoch: 1,
      mods: {},
      logs: [],
      deviceLedger: createEmptyDeviceLedger(),
    };
  }
  raw.stats.deviceLedger = ensureDeviceLedger(raw.stats.deviceLedger);
  if (typeof raw.stats.resetEpoch !== 'number') {
    raw.stats.resetEpoch = 1;
  }
  if (!Array.isArray(raw.mods)) raw.mods = [];
  if (!Array.isArray(raw.users)) raw.users = [];
  if (!Array.isArray(raw.stats.logs)) raw.stats.logs = [];
  if (!raw.stats.mods || typeof raw.stats.mods !== 'object') raw.stats.mods = {};
  return raw;
}

function loadLocalDb(): DatabaseSchema {
  if (!fs.existsSync(DB_PATH)) {
    const seeded = createInitialDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seeded, null, 2));
    return seeded;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    return normalizeDatabase(JSON.parse(raw) as DatabaseSchema);
  } catch {
    const seeded = createInitialDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seeded, null, 2));
    return seeded;
  }
}

let db: DatabaseSchema = loadLocalDb();

async function initMongoIfConfigured(): Promise<void> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) return;

  try {
    mongoClient = new MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
    await mongoClient.connect();
    mongoDb = mongoClient.db('gm_mod');
    mongoStateColl = mongoDb.collection<{ _id: string; data: DatabaseSchema }>('lmod_state');
    mongoCredsColl = mongoDb.collection<{ _id: string; data: CredentialsFile }>('lmod_creds');
    mongoGridFs = new GridFSBucket(mongoDb, { bucketName: 'zips' });

    const existingState = await mongoStateColl.findOne({ _id: 'global' });
    if (existingState?.data) {
      db = normalizeDatabase(existingState.data);
    } else {
      await mongoStateColl.updateOne(
        { _id: 'global' },
        { $set: { data: db } },
        { upsert: true }
      );
    }

    // Sync local credentials into Mongo if Mongo has none yet
    const existingCreds = await mongoCredsColl.findOne({ _id: 'auth' });
    const localCreds = loadCredentialsFile();
    if (!existingCreds && (localCreds.admin || localCreds.owner)) {
      await mongoCredsColl.updateOne(
        { _id: 'auth' },
        { $set: { data: localCreds } },
        { upsert: true }
      );
    } else if (existingCreds?.data) {
      fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(existingCreds.data, null, 2));
    }

    dbBackend = 'mongodb';
    console.log('LMOD-FREE connected to MongoDB Atlas (Render production mode).');
  } catch (err) {
    console.warn('MongoDB unavailable, continuing with local JSON store:', err instanceof Error ? err.message : err);
    dbBackend = 'local';
  }
}

function saveDb() {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
  if (mongoStateColl && dbBackend === 'mongodb') {
    void mongoStateColl
      .updateOne({ _id: 'global' }, { $set: { data: db } }, { upsert: true })
      .catch(() => {});
  }
}

function loadCredentialsFile(): CredentialsFile {
  let creds: CredentialsFile = {};
  if (fs.existsSync(CREDENTIALS_PATH)) {
    try {
      creds = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf-8')) as CredentialsFile;
    } catch {
      creds = {};
    }
  }
  if (!creds.admin && fs.existsSync(LEGACY_ADMIN_PATH)) {
    try {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_ADMIN_PATH, 'utf-8')) as CredentialRecord;
      if (legacy?.email && legacy?.passwordHash) {
        creds.admin = legacy;
        fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(creds, null, 2));
      }
    } catch {
      // ignore invalid legacy file
    }
  }
  return creds;
}

function saveCredentialsFile(creds: CredentialsFile) {
  fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(creds, null, 2));
  if (mongoCredsColl && dbBackend === 'mongodb') {
    void mongoCredsColl
      .updateOne({ _id: 'auth' }, { $set: { data: creds } }, { upsert: true })
      .catch(() => {});
  }
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getEnvCredentials(role: AuthRole): { configured: boolean; email: string; password: string } {
  if (role === 'owner') {
    const pass = (process.env.OWNER_PASSWORD || process.env.OWNER_PASS || '').trim();
    const email = (process.env.OWNER_EMAIL || 'owner@lmod.local').trim().toLowerCase();
    return { configured: pass.length > 0, email, password: pass };
  }
  const pass = (process.env.ADMIN_PASSWORD || process.env.ADMIN_PASS || '').trim();
  const email = (process.env.ADMIN_EMAIL || 'admin@lmod.local').trim().toLowerCase();
  return { configured: pass.length > 0, email, password: pass };
}

function signSessionToken(email: string, role: AuthRole): string {
  const payload: SessionPayload = {
    jti: crypto.randomUUID(),
    email,
    role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!payload.jti || !payload.role || !payload.exp || payload.exp < Date.now()) {
      return null;
    }
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

function isSafeImageOrUrl(raw: string, allowDataImage = false): boolean {
  if (!raw || typeof raw !== 'string') return false;
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(raw)) {
    return true;
  }
  return isSafeHttpUrl(raw);
}

function cleanupUnreferencedZip(storedName: string | undefined) {
  if (!storedName) return;
  const stillReferenced = db.mods.some((m) => m.zipFile && m.zipFile.storedName === storedName);
  if (stillReferenced) return;

  const safeName = path.basename(storedName);
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore cleanup error
    }
  }

  if (mongoGridFs && dbBackend === 'mongodb') {
    void mongoGridFs
      .find({ filename: safeName })
      .toArray()
      .then((files) => Promise.all(files.map((f) => mongoGridFs!.delete(f._id))))
      .catch(() => {});
  }
}

function pushLog(type: DatabaseSchema['stats']['logs'][number]['type'], msg: string) {
  db.stats.logs.unshift({
    type,
    time: new Date().toLocaleTimeString(),
    msg,
  });
  if (db.stats.logs.length > 60) {
    db.stats.logs = db.stats.logs.slice(0, 60);
  }
}

function getBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice('Bearer '.length).trim();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  if (!db.settings.adminPanelEnabled && session.role !== 'owner') {
    res.status(403).json({ error: 'Admin panel has been disabled by the Owner.' });
    return;
  }
  (req as Request & { authSession?: SessionPayload }).authSession = session;
  next();
}

function requireOwner(req: Request, res: Response, next: NextFunction) {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Owner authentication required.' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  if (session.role !== 'owner') {
    res.status(403).json({ error: 'Owner privileges required.' });
    return;
  }
  (req as Request & { authSession?: SessionPayload }).authSession = session;
  next();
}

const pendingGridFsUploads = new Map<string, Promise<void>>();

function syncZipToGridFsBackground(storedBasename: string, storedPath: string) {
  if (!mongoGridFs || dbBackend !== 'mongodb') return;
  const task = new Promise<void>((resolve) => {
    try {
      const uploadStream = mongoGridFs!.openUploadStream(storedBasename, {
        metadata: { contentType: 'application/zip' },
      });
      uploadStream.on('finish', () => resolve());
      uploadStream.on('error', (err) => {
        console.warn(`Background GridFS sync error for ${storedBasename}:`, err);
        resolve();
      });
      fs.createReadStream(storedPath)
        .on('error', () => resolve())
        .pipe(uploadStream);
    } catch {
      resolve();
    }
  }).finally(() => {
    pendingGridFsUploads.delete(storedBasename);
  });
  pendingGridFsUploads.set(storedBasename, task);
}

interface ChunkUploadSession {
  uploadId: string;
  storedBasename: string;
  partPath: string;
  finalPath: string;
  originalName: string;
  sizeBytes: number;
  chunkSize: number;
  totalChunks: number;
  receivedChunks: Set<number>;
  sha256?: string;
  createdAt: number;
  updatedAt: number;
}

const chunkUploadSessions = new Map<string, ChunkUploadSession>();
const CHUNK_SESSION_TTL_MS = 30 * 60 * 1000;

function cleanupStaleChunkSessions() {
  const cutoff = Date.now() - CHUNK_SESSION_TTL_MS;
  for (const [id, session] of chunkUploadSessions.entries()) {
    if (session.updatedAt < cutoff) {
      chunkUploadSessions.delete(id);
      if (fs.existsSync(session.partPath)) {
        try {
          fs.unlinkSync(session.partPath);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeName = sanitizeZipFilename(file.originalname);
    const unique = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;
    cb(null, unique);
  },
});

const uploadZipMiddleware = multer({
  storage: uploadStorage,
  limits: {
    fileSize: MAX_ZIP_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    const allowedMimes = [
      'application/zip',
      'application/x-zip-compressed',
      'application/octet-stream',
      'multipart/x-zip',
    ];
    if (!lower.endsWith('.zip') && !allowedMimes.includes(file.mimetype)) {
      cb(new Error('Only .zip files are allowed.'));
      return;
    }
    cb(null, true);
  },
});

function inspectZipFileOnDisk(
  filePath: string,
  fileSize: number
): { validMagic: boolean; validArchive: boolean; entryCount: number; entriesPreview: string[] } {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = new Uint8Array(4);
    const headerRead = fs.readSync(fd, header, 0, 4, 0);
    if (headerRead < 4 || !isZipMagicBytes(header)) {
      return { validMagic: false, validArchive: false, entryCount: 0, entriesPreview: [] };
    }

    const tailSize = Math.min(fileSize, 70 * 1024);
    const tailStart = Math.max(0, fileSize - tailSize);
    const tailBuf = new Uint8Array(tailSize);
    fs.readSync(fd, tailBuf, 0, tailSize, tailStart);

    const eocd = findZipEocd(tailBuf);
    if (!eocd) {
      return { validMagic: true, validArchive: false, entryCount: 0, entriesPreview: [] };
    }

    // Handle Zip64 sentinel or standard EOCD offsets without reading entire 1GB file
    if (eocd.cdOffset === 0xffffffff || eocd.totalEntries === 0xffff) {
      return { validMagic: true, validArchive: true, entryCount: eocd.totalEntries, entriesPreview: [] };
    }

    if (eocd.cdOffset + eocd.cdSize > fileSize) {
      return { validMagic: true, validArchive: false, entryCount: 0, entriesPreview: [] };
    }

    const cdReadLen = Math.min(eocd.cdSize, 2 * 1024 * 1024);
    const cdBuf = new Uint8Array(cdReadLen);
    fs.readSync(fd, cdBuf, 0, cdReadLen, eocd.cdOffset);
    const entriesPreview = parseCentralDirectoryEntries(cdBuf, eocd.totalEntries, 8);

    return {
      validMagic: true,
      validArchive: true,
      entryCount: eocd.totalEntries,
      entriesPreview,
    };
  } finally {
    fs.closeSync(fd);
  }
}

function collectRenderProjectEntries(): ZipBuildEntry[] {
  const entries: ZipBuildEntry[] = [];
  const rootFiles = [
    'package.json',
    'package-lock.json',
    'render.yaml',
    '.npmrc',
    '.env.example',
    '.gitignore',
    'index.html',
    'tsconfig.json',
    'vite.config.ts',
    'server.ts',
    'metadata.json',
  ];

  for (const rel of rootFiles) {
    const abs = path.resolve(ROOT_DIR, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      entries.push({
        name: rel,
        data: new Uint8Array(fs.readFileSync(abs)),
      });
    }
  }

  function walkDir(dirAbs: string, relPrefix: string, skipDirs: Set<string>) {
    if (!fs.existsSync(dirAbs)) return;
    const items = fs.readdirSync(dirAbs, { withFileTypes: true });
    for (const item of items) {
      const relPath = `${relPrefix}/${item.name}`;
      if (skipDirs.has(relPath) || item.name.startsWith('.DS_Store')) continue;
      const absPath = path.resolve(dirAbs, item.name);
      if (item.isDirectory()) {
        walkDir(absPath, relPath, skipDirs);
      } else if (item.isFile()) {
        entries.push({
          name: relPath,
          data: new Uint8Array(fs.readFileSync(absPath)),
        });
      }
    }
  }

  walkDir(path.resolve(ROOT_DIR, 'src'), 'src', new Set());
  walkDir(path.resolve(ROOT_DIR, 'public'), 'public', new Set(['public/assets/aistudio']));

  return entries;
}

async function startServer() {
  await initMongoIfConfigured();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // ==========================================
  // Health Check (Render / Cloud Run ready)
  // ==========================================
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'lmod-free',
      db: dbBackend,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  // ==========================================
  // Dual-Role Auth & First-Run Setup Routes
  // ==========================================
  function getAuthStatus(role: AuthRole) {
    const envCfg = getEnvCredentials(role);
    const creds = loadCredentialsFile();
    const record = role === 'owner' ? creds.owner : creds.admin;
    return {
      role,
      needsSetup: !envCfg.configured && !record,
      envConfigured: envCfg.configured,
      adminPanelEnabled: db.settings.adminPanelEnabled,
    };
  }

  app.get('/api/admin/status', (_req, res) => {
    res.json(getAuthStatus('admin'));
  });

  app.get('/api/auth/status', (req, res) => {
    const role: AuthRole = req.query.role === 'owner' ? 'owner' : 'admin';
    res.json(getAuthStatus(role));
  });

  function handleBootstrap(role: AuthRole, req: Request, res: Response) {
    const envCfg = getEnvCredentials(role);
    const creds = loadCredentialsFile();
    const existing = role === 'owner' ? creds.owner : creds.admin;

    if (envCfg.configured || existing) {
      res.status(409).json({
        error: `${role === 'owner' ? 'Owner' : 'Admin'} credentials are already configured.`,
      });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const record: CredentialRecord = {
      email,
      salt,
      passwordHash: hashPassword(password, salt),
      createdAt: Date.now(),
    };

    if (role === 'owner') creds.owner = record;
    else creds.admin = record;
    saveCredentialsFile(creds);

    const token = signSessionToken(email, role);
    pushLog('login', `${role === 'owner' ? 'Owner' : 'Admin'} account claimed (${email})`);
    saveDb();

    res.json({ ok: true, token, role, email });
  }

  app.post('/api/admin/bootstrap', (req, res) => handleBootstrap('admin', req, res));

  app.post('/api/auth/bootstrap', (req, res) => {
    const role: AuthRole = req.body?.role === 'owner' ? 'owner' : 'admin';
    handleBootstrap(role, req, res);
  });

  app.post('/api/login', (req, res) => {
    const requestedRole: AuthRole = req.body?.type === 'owner' ? 'owner' : 'admin';
    if (requestedRole === 'admin' && !db.settings.adminPanelEnabled) {
      res.status(403).json({ error: 'Admin panel has been disabled by Owner.' });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const envCfg = getEnvCredentials(requestedRole);
    let valid = false;

    if (envCfg.configured) {
      valid =
        safeEqualString(email, envCfg.email) && safeEqualString(password, envCfg.password);
    } else {
      const creds = loadCredentialsFile();
      const record = requestedRole === 'owner' ? creds.owner : creds.admin;
      if (!record) {
        res.status(400).json({
          error: `${requestedRole === 'owner' ? 'Owner' : 'Admin'} account not yet claimed. Complete setup first.`,
        });
        return;
      }
      const attemptHash = hashPassword(password, record.salt);
      valid =
        safeEqualString(email, record.email) && safeEqualString(attemptHash, record.passwordHash);
    }

    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signSessionToken(email, requestedRole);
    pushLog('login', `${requestedRole === 'owner' ? 'Owner' : 'Admin'} signed in (${email})`);
    saveDb();

    res.json({ ok: true, token, role: requestedRole, email });
  });

  app.get('/api/verify', (req, res) => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const session = verifySessionToken(token);
    if (!session) {
      res.status(401).json({ error: 'Session expired.' });
      return;
    }

    const requestedRole = req.query.role === 'owner' ? 'owner' : 'admin';
    if (requestedRole === 'owner' && session.role !== 'owner') {
      res.status(403).json({ error: 'Owner role required.' });
      return;
    }
    if (!db.settings.adminPanelEnabled && session.role !== 'owner') {
      res.status(403).json({ error: 'Admin panel has been disabled by Owner.' });
      return;
    }

    res.json({
      ok: true,
      role: session.role,
      email: session.email,
      elevated: session.role === 'owner' && requestedRole === 'admin',
    });
  });

  app.post('/api/logout', (req, res) => {
    const token = getBearerToken(req);
    if (token) {
      const session = verifySessionToken(token);
      if (session?.jti) revokedTokens.add(session.jti);
    }
    res.json({ ok: true });
  });

  // ==========================================
  // Public Storefront & Settings Routes
  // ==========================================
  app.get('/api/settings', (_req, res) => {
    res.json(db.settings);
  });

  app.post('/api/settings', requireAdmin, (req, res) => {
    const session = (req as Request & { authSession?: SessionPayload }).authSession;
    const body = req.body || {};

    if (Array.isArray(body.categories)) {
      db.settings.categories = (body.categories as Array<{ id?: unknown; name?: unknown; icon?: unknown }>)
        .filter((c): c is { id: string; name: string; icon?: string } => {
          return (
            Boolean(c) &&
            typeof c.id === 'string' &&
            typeof c.name === 'string'
          );
        })
        .map((c) => ({
          id: c.id.slice(0, 64),
          name: c.name.trim().slice(0, 60),
          icon: typeof c.icon === 'string' ? c.icon.slice(0, 40) : 'fa-tag',
        }));
    }
    if (typeof body.announcement === 'string') {
      db.settings.announcement = body.announcement.slice(0, 300);
    }
    if (typeof body.downloadsEnabled === 'boolean') {
      db.settings.downloadsEnabled = body.downloadsEnabled;
    }
    if (typeof body.maintenance === 'boolean') {
      db.settings.maintenance = body.maintenance;
    }

    // Owner-only site controls & branding fields
    if (session?.role === 'owner') {
      if (typeof body.adminPanelEnabled === 'boolean') {
        db.settings.adminPanelEnabled = body.adminPanelEnabled;
      }
      if (typeof body.registrationOpen === 'boolean') {
        db.settings.registrationOpen = body.registrationOpen;
      }
      if (typeof body.logoText === 'string') {
        db.settings.logoText = body.logoText.trim().slice(0, 40) || 'LMOD-FREE';
      }
      if (typeof body.heroTitle === 'string') {
        db.settings.heroTitle = body.heroTitle.trim().slice(0, 140);
      }
      if (typeof body.heroSubtitle === 'string') {
        db.settings.heroSubtitle = body.heroSubtitle.trim().slice(0, 320);
      }
      if (typeof body.safePromise === 'string') {
        db.settings.safePromise = body.safePromise.trim().slice(0, 1000);
      }
      if (typeof body.safeRules === 'string') {
        db.settings.safeRules = body.safeRules.trim().slice(0, 1500);
      }
      if (typeof body.loaderTitle === 'string') {
        db.settings.loaderTitle = body.loaderTitle.trim().slice(0, 120);
      }
      if (typeof body.loaderSubtitle === 'string') {
        db.settings.loaderSubtitle = body.loaderSubtitle.trim().slice(0, 200);
      }
      if (typeof body.loaderImage === 'string') {
        if (body.loaderImage === '' || isSafeImageOrUrl(body.loaderImage, true)) {
          db.settings.loaderImage = body.loaderImage;
        }
      }
      if (Array.isArray(body.communityLinks)) {
        const sanitizedLinks: CommunityLink[] = [];
        for (const rawLink of body.communityLinks) {
          if (!rawLink || typeof rawLink.name !== 'string' || typeof rawLink.url !== 'string') {
            continue;
          }
          if (!isSafeHttpUrl(rawLink.url)) continue;
          const img =
            typeof rawLink.image === 'string' && isSafeImageOrUrl(rawLink.image, true)
              ? rawLink.image
              : '';
          sanitizedLinks.push({
            id: typeof rawLink.id === 'string' ? rawLink.id : crypto.randomUUID(),
            name: rawLink.name.trim().slice(0, 60),
            url: rawLink.url.trim(),
            icon: typeof rawLink.icon === 'string' ? rawLink.icon.trim().slice(0, 40) : 'fa-link',
            color:
              typeof rawLink.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(rawLink.color)
                ? rawLink.color
                : '#8b5cf6',
            image: img,
          });
        }
        db.settings.communityLinks = sanitizedLinks;
      }
    }

    saveDb();
    res.json({ ok: true, settings: db.settings });
  });

  app.get('/api/mods', (_req, res) => {
    res.json(db.mods);
  });

  // ==========================================
  // .zip Upload (Fast Raw, Parallel Chunked & Multipart) & Streaming Download
  // ==========================================
  function finalizeZipFileOnDisk(
    storedBasename: string,
    storedPath: string,
    safeOriginalName: string,
    sizeBytes: number,
    sha256?: string
  ): { ok: true; zipFile: ZipPackageMeta } | { ok: false; status: number; error: string } {
    const inspection = inspectZipFileOnDisk(storedPath, sizeBytes);
    if (!inspection.validMagic) {
      if (fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
      return {
        ok: false,
        status: 400,
        error: 'Invalid file signature. File must be a genuine .zip archive.',
      };
    }

    if (!inspection.validArchive) {
      if (fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
      return { ok: false, status: 400, error: 'Corrupted or incomplete .zip archive.' };
    }

    // Stream to MongoDB GridFS in background so upload finishes immediately at wire speed
    syncZipToGridFsBackground(storedBasename, storedPath);

    const cleanSha =
      typeof sha256 === 'string' && /^[a-f0-9]{64}$/i.test(sha256.trim())
        ? sha256.trim().toLowerCase()
        : undefined;

    const meta: ZipPackageMeta = {
      storedName: storedBasename,
      originalName: safeOriginalName,
      sizeBytes,
      sizeFormatted: formatFileSize(sizeBytes),
      entryCount: inspection.entryCount,
      entriesPreview: inspection.entriesPreview,
      uploadedAt: Date.now(),
      ...(cleanSha ? { sha256: cleanSha } : {}),
    };

    pushLog('upload', `Uploaded .zip package: ${safeOriginalName} (${meta.sizeFormatted})`);
    saveDb();
    return { ok: true, zipFile: meta };
  }

  // Fast 1-shot raw binary upload (<= 16 MB) — zero multipart boundary overhead
  app.post(
    '/api/upload-zip/raw',
    requireAdmin,
    express.raw({ type: 'application/octet-stream', limit: '16mb' }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Raw binary .zip body is required.' });
        return;
      }

      const rawHeaderName =
        typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : 'package.zip';
      let decodedName = 'package.zip';
      try {
        decodedName = decodeURIComponent(rawHeaderName);
      } catch {
        decodedName = rawHeaderName;
      }

      if (!decodedName.toLowerCase().endsWith('.zip')) {
        res.status(400).json({ error: 'Only .zip files are allowed.' });
        return;
      }

      const sizeBytes = req.body.length;
      if (sizeBytes < 22 || sizeBytes > 16 * 1024 * 1024) {
        res.status(400).json({ error: 'Invalid .zip size for fast single-shot upload.' });
        return;
      }

      if (!isZipMagicBytes(req.body.subarray(0, 4))) {
        res
          .status(400)
          .json({ error: 'Invalid file signature. File must be a genuine .zip archive.' });
        return;
      }

      const safeOriginalName = sanitizeZipFilename(decodedName);
      const storedBasename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeOriginalName}`;
      const storedPath = path.resolve(UPLOADS_DIR, storedBasename);
      if (!storedPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }

      try {
        await fs.promises.writeFile(storedPath, req.body);
        const shaHeader =
          typeof req.headers['x-file-sha256'] === 'string' ? req.headers['x-file-sha256'] : undefined;
        const result = finalizeZipFileOnDisk(
          storedBasename,
          storedPath,
          safeOriginalName,
          sizeBytes,
          shaHeader
        );
        if (!result.ok) {
          res.status(result.status).json({ error: result.error });
          return;
        }
        res.json({ ok: true, zipFile: result.zipFile });
      } catch {
        if (fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
        res.status(500).json({ error: 'Failed to save uploaded .zip archive.' });
      }
    }
  );

  // Parallel chunked upload: Step 1 — Initialize upload session
  app.post('/api/upload-zip/init', requireAdmin, async (req, res) => {
    cleanupStaleChunkSessions();
    const rawName = typeof req.body?.filename === 'string' ? req.body.filename : '';
    const sizeBytes = Number(req.body?.sizeBytes);
    const requestedChunk = Number(req.body?.chunkSize);
    const sha256 = typeof req.body?.sha256 === 'string' ? req.body.sha256 : undefined;

    if (!rawName || !rawName.toLowerCase().endsWith('.zip')) {
      res.status(400).json({ error: 'Only .zip files are allowed.' });
      return;
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes < 22 || sizeBytes > MAX_ZIP_UPLOAD_BYTES) {
      res.status(400).json({ error: 'Archive size must be between 22 B and 1 GB.' });
      return;
    }

    const chunkSize = Number.isFinite(requestedChunk)
      ? Math.max(512 * 1024, Math.min(Math.floor(requestedChunk), 8 * 1024 * 1024))
      : 4 * 1024 * 1024;
    const totalChunks = Math.ceil(sizeBytes / chunkSize);

    const safeOriginalName = sanitizeZipFilename(rawName);
    const uploadId = crypto.randomUUID();
    const storedBasename = `${Date.now()}-${uploadId.slice(0, 8)}-${safeOriginalName}`;
    const partPath = path.resolve(UPLOADS_DIR, `${uploadId}.part`);
    const finalPath = path.resolve(UPLOADS_DIR, storedBasename);

    if (
      !partPath.startsWith(UPLOADS_DIR + path.sep) ||
      !finalPath.startsWith(UPLOADS_DIR + path.sep)
    ) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }

    try {
      const fh = await fs.promises.open(partPath, 'w');
      await fh.close();

      chunkUploadSessions.set(uploadId, {
        uploadId,
        storedBasename,
        partPath,
        finalPath,
        originalName: safeOriginalName,
        sizeBytes,
        chunkSize,
        totalChunks,
        receivedChunks: new Set<number>(),
        sha256,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      res.json({ ok: true, uploadId, chunkSize, totalChunks });
    } catch {
      res.status(500).json({ error: 'Failed to initialize .zip upload session.' });
    }
  });

  // Parallel chunked upload: Step 2 — Write raw binary chunk at exact byte offset
  app.post(
    '/api/upload-zip/chunk/:uploadId/:index',
    requireAdmin,
    express.raw({ type: 'application/octet-stream', limit: '10mb' }),
    async (req, res) => {
      const uploadId = String(req.params.uploadId || '');
      const index = Number(req.params.index);
      const session = chunkUploadSessions.get(uploadId);

      if (!session) {
        res.status(404).json({ error: 'Upload session not found or expired.' });
        return;
      }
      if (!Number.isInteger(index) || index < 0 || index >= session.totalChunks) {
        res.status(400).json({ error: 'Invalid chunk index.' });
        return;
      }
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Binary chunk payload required.' });
        return;
      }

      const expectedOffset = index * session.chunkSize;
      const expectedLen = Math.min(session.chunkSize, session.sizeBytes - expectedOffset);
      if (req.body.length !== expectedLen) {
        res.status(400).json({
          error: `Chunk ${index} size mismatch (expected ${expectedLen}, got ${req.body.length}).`,
        });
        return;
      }

      if (index === 0 && !isZipMagicBytes(req.body.subarray(0, 4))) {
        chunkUploadSessions.delete(uploadId);
        if (fs.existsSync(session.partPath)) fs.unlinkSync(session.partPath);
        res
          .status(400)
          .json({ error: 'Invalid file signature. File must be a genuine .zip archive.' });
        return;
      }

      try {
        const fh = await fs.promises.open(session.partPath, 'r+');
        try {
          await fh.write(req.body, 0, req.body.length, expectedOffset);
        } finally {
          await fh.close();
        }
        session.receivedChunks.add(index);
        session.updatedAt = Date.now();
        res.json({
          ok: true,
          index,
          received: session.receivedChunks.size,
          totalChunks: session.totalChunks,
        });
      } catch {
        res.status(500).json({ error: `Failed to write chunk ${index}.` });
      }
    }
  );

  // Parallel chunked upload: Step 3 — Verify & finalize immediately
  app.post('/api/upload-zip/complete/:uploadId', requireAdmin, async (req, res) => {
    const uploadId = String(req.params.uploadId || '');
    const session = chunkUploadSessions.get(uploadId);
    if (!session) {
      res.status(404).json({ error: 'Upload session not found or expired.' });
      return;
    }

    if (session.receivedChunks.size !== session.totalChunks) {
      res.status(400).json({
        error: `Upload incomplete (${session.receivedChunks.size}/${session.totalChunks} chunks received).`,
      });
      return;
    }

    chunkUploadSessions.delete(uploadId);

    try {
      const stat = await fs.promises.stat(session.partPath);
      if (stat.size !== session.sizeBytes) {
        await fs.promises.unlink(session.partPath).catch(() => {});
        res.status(400).json({ error: 'Assembled .zip file size mismatch.' });
        return;
      }

      await fs.promises.rename(session.partPath, session.finalPath);

      const shaFromBody =
        typeof req.body?.sha256 === 'string' ? req.body.sha256 : session.sha256;
      const result = finalizeZipFileOnDisk(
        session.storedBasename,
        session.finalPath,
        session.originalName,
        session.sizeBytes,
        shaFromBody
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true, zipFile: result.zipFile });
    } catch {
      if (fs.existsSync(session.partPath)) fs.unlinkSync(session.partPath);
      if (fs.existsSync(session.finalPath)) fs.unlinkSync(session.finalPath);
      res.status(500).json({ error: 'Failed to finalize uploaded .zip archive.' });
    }
  });

  app.delete('/api/upload-zip/abort/:uploadId', requireAdmin, (req, res) => {
    const uploadId = String(req.params.uploadId || '');
    const session = chunkUploadSessions.get(uploadId);
    if (session) {
      chunkUploadSessions.delete(uploadId);
      if (fs.existsSync(session.partPath)) {
        try {
          fs.unlinkSync(session.partPath);
        } catch {
          // ignore
        }
      }
    }
    res.json({ ok: true });
  });

  // Backward-compatible multipart .zip upload (also non-blocking GridFS sync)
  app.post('/api/upload-zip', requireAdmin, (req, res) => {
    uploadZipMiddleware.single('zipFile')(req, res, (err: unknown) => {
      if (err) {
        const msg = err instanceof Error ? err.message : 'Failed to upload .zip file.';
        res.status(400).json({ error: msg });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No .zip file provided.' });
        return;
      }

      const storedBasename = path.basename(file.filename);
      const storedPath = path.resolve(UPLOADS_DIR, storedBasename);
      if (!storedPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }

      try {
        const safeOriginalName = sanitizeZipFilename(file.originalname);
        const result = finalizeZipFileOnDisk(
          storedBasename,
          storedPath,
          safeOriginalName,
          file.size
        );
        if (!result.ok) {
          res.status(result.status).json({ error: result.error });
          return;
        }
        res.json({ ok: true, zipFile: result.zipFile });
      } catch {
        if (fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
        res.status(500).json({ error: 'Failed to process uploaded .zip archive.' });
      }
    });
  });

  app.get('/api/mods/:id/download', async (req, res) => {
    if (!db.settings.downloadsEnabled) {
      res.status(403).json({ error: 'Downloads are temporarily disabled by Owner.' });
      return;
    }

    const modId = Number(req.params.id);
    const mod = db.mods.find((m) => m.id === modId);
    if (!mod) {
      res.status(404).json({ error: 'Mod not found.' });
      return;
    }

    if (mod.zipFile && mod.zipFile.storedName) {
      const safeBasename = path.basename(mod.zipFile.storedName);
      const resolvedPath = path.resolve(UPLOADS_DIR, safeBasename);
      const downloadFilename = sanitizeZipFilename(mod.zipFile.originalName || `${mod.title}.zip`);

      if (resolvedPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.sendFile(resolvedPath);
        return;
      }

      const pendingSync = pendingGridFsUploads.get(safeBasename);
      if (pendingSync) {
        await pendingSync;
      }

      // Restore from MongoDB GridFS if container restarted on Render
      if (mongoGridFs && dbBackend === 'mongodb') {
        const files = await mongoGridFs.find({ filename: safeBasename }).limit(1).toArray();
        if (files.length > 0) {
          res.setHeader('Content-Type', 'application/zip');
          res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          mongoGridFs.openDownloadStreamByName(safeBasename).pipe(res);
          return;
        }
      }

      res.status(404).json({ error: 'Uploaded .zip package was not found on server.' });
      return;
    }

    if (isSafeHttpUrl(mod.downloadUrl)) {
      res.redirect(mod.downloadUrl);
      return;
    }

    res.status(404).json({ error: 'No valid download source attached to this mod.' });
  });

  app.post('/api/mods', requireAdmin, (req, res) => {
    const body = req.body || {};
    const zipFile: ZipPackageMeta | null =
      body.zipFile && typeof body.zipFile.storedName === 'string' ? body.zipFile : null;

    if (zipFile) {
      const candidatePath = path.resolve(UPLOADS_DIR, path.basename(zipFile.storedName));
      const existsLocally =
        candidatePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(candidatePath);
      if (!existsLocally && dbBackend !== 'mongodb') {
        res.status(400).json({ error: 'Referenced .zip package does not exist on server.' });
        return;
      }
    }

    const validation = validateModInput({
      title: body.title,
      game: body.game,
      category: body.category,
      desc: body.desc,
      downloadUrl: body.downloadUrl,
      hasZipFile: Boolean(zipFile),
      youtubeUrl: body.youtubeUrl,
    });

    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const images: string[] =
      Array.isArray(body.images) && body.images.length > 0
        ? body.images.filter(
            (i: unknown) => typeof i === 'string' && isSafeImageOrUrl(i.trim(), true)
          )
        : [
            'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=900&q=80',
          ];

    const features: string[] = Array.isArray(body.features)
      ? body.features.filter((f: unknown) => typeof f === 'string' && f.trim().length > 0)
      : [];

    const editId = body.id ? Number(body.id) : null;

    if (editId) {
      const idx = db.mods.findIndex((m) => m.id === editId);
      if (idx === -1) {
        res.status(404).json({ error: 'Mod not found.' });
        return;
      }

      const previousZipName = db.mods[idx].zipFile?.storedName;
      const finalDownloadUrl = zipFile
        ? `/api/mods/${editId}/download`
        : String(body.downloadUrl).trim();

      db.mods[idx] = {
        ...db.mods[idx],
        title: String(body.title).trim(),
        game: String(body.game).trim(),
        category: String(body.category).trim(),
        desc: String(body.desc).trim(),
        img: images[0],
        images,
        author: typeof body.author === 'string' && body.author.trim() ? body.author.trim() : 'Loch',
        version:
          typeof body.version === 'string' && body.version.trim() ? body.version.trim() : '1.0',
        size:
          typeof body.size === 'string' && body.size.trim()
            ? body.size.trim()
            : zipFile
            ? zipFile.sizeFormatted
            : '15MB',
        badge: body.badge || db.mods[idx].badge || 'NEW',
        features,
        youtubeUrl: typeof body.youtubeUrl === 'string' ? body.youtubeUrl.trim() : '',
        downloadUrl: finalDownloadUrl,
        zipFile,
      };

      if (previousZipName && previousZipName !== zipFile?.storedName) {
        cleanupUnreferencedZip(previousZipName);
      }

      saveDb();
      res.json({ ok: true, mod: db.mods[idx] });
      return;
    }

    const newId = Date.now();
    const newMod: ModItem = {
      id: newId,
      title: String(body.title).trim(),
      game: String(body.game).trim(),
      category: String(body.category).trim(),
      desc: String(body.desc).trim(),
      img: images[0],
      images,
      author: typeof body.author === 'string' && body.author.trim() ? body.author.trim() : 'Loch',
      version: typeof body.version === 'string' && body.version.trim() ? body.version.trim() : '1.0',
      size:
        typeof body.size === 'string' && body.size.trim()
          ? body.size.trim()
          : zipFile
          ? zipFile.sizeFormatted
          : '15MB',
      badge: body.badge || 'NEW',
      features,
      youtubeUrl: typeof body.youtubeUrl === 'string' ? body.youtubeUrl.trim() : '',
      downloadUrl: zipFile ? `/api/mods/${newId}/download` : String(body.downloadUrl).trim(),
      zipFile,
    };

    db.mods.unshift(newMod);
    db.stats.mods[String(newId)] = { downloads: 0, loves: 0, ratings: 0 };
    pushLog(
      'upload',
      zipFile
        ? `Published "${newMod.title}" with .zip (${zipFile.originalName})`
        : `Published "${newMod.title}"`
    );
    saveDb();

    res.json({ ok: true, mod: newMod });
  });

  app.delete('/api/mods/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const idx = db.mods.findIndex((m) => m.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Mod not found.' });
      return;
    }
    const [removed] = db.mods.splice(idx, 1);
    delete db.stats.mods[String(id)];
    if (removed.zipFile?.storedName) {
      cleanupUnreferencedZip(removed.zipFile.storedName);
    }
    saveDb();
    res.json({ ok: true });
  });

  // ==========================================
  // Owner-Only Render Project .zip Bundle Export
  // ==========================================
  app.get('/api/owner/export-render-zip', requireOwner, (_req, res) => {
    try {
      const entries = collectRenderProjectEntries();
      const archiveBytes = buildZipArchive(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="lmod-free-render.zip"');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(Buffer.from(archiveBytes));
    } catch {
      res.status(500).json({ error: 'Failed to package Render project archive.' });
    }
  });

  // ==========================================
  // Device Auth, Users (Owner Block/Delete) & Stats
  // ==========================================
  app.post('/api/auth-device', (req, res) => {
    const deviceId =
      typeof req.body?.deviceId === 'string'
        ? req.body.deviceId.slice(0, 128)
        : `dev-${Date.now()}`;
    const country = typeof req.body?.country === 'string' ? req.body.country.slice(0, 4) : 'UN';
    const device =
      typeof req.body?.device === 'string' ? req.body.device.slice(0, 80) : 'Desktop PC';
    const version =
      typeof req.body?.version === 'string' ? req.body.version.slice(0, 60) : 'Unknown OS';

    let user = db.users.find((u) => u.deviceId === deviceId);
    if (user && user.isBlocked) {
      res.status(403).json({ blocked: true, error: 'Your device has been blocked by Owner.' });
      return;
    }

    if (!user) {
      user = {
        id: crypto.randomUUID(),
        deviceId,
        name: `Guest-${deviceId.slice(0, 5)}`,
        country,
        device,
        version,
        online: true,
        isBlocked: false,
        lastSeen: Date.now(),
      };
      db.users.unshift(user);
      db.stats.total_users = db.users.length;
    } else {
      user.country = country || user.country;
      user.device = device || user.device;
      user.version = version || user.version;
      user.online = true;
      user.lastSeen = Date.now();
    }

    saveDb();
    res.json({ ok: true, user });
  });

  app.post('/api/user-verify', (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const user = db.users.find((u) => u.id === id);
    if (!user) {
      res.json({ ok: true });
      return;
    }
    if (user.isBlocked) {
      res.json({ ok: false, blocked: true });
      return;
    }
    user.online = true;
    user.lastSeen = Date.now();
    res.json({ ok: true });
  });

  app.post('/api/user-offline', (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const user = db.users.find((u) => u.id === id);
    if (user) {
      user.online = false;
      user.lastSeen = Date.now();
    }
    res.json({ ok: true });
  });

  app.get('/api/users', requireAdmin, (_req, res) => {
    const now = Date.now();
    res.json(
      db.users.map((u) => ({
        ...u,
        online: Boolean(u.online && !u.isBlocked && now - u.lastSeen < 120_000),
      }))
    );
  });

  app.post('/api/users/:id/block', requireOwner, (req, res) => {
    const id = String(req.params.id);
    const user = db.users.find((u) => String(u.id) === id);
    if (!user) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    user.isBlocked = !user.isBlocked;
    if (user.isBlocked) user.online = false;
    saveDb();
    res.json({ ok: true, isBlocked: user.isBlocked });
  });

  app.delete('/api/users/:id', requireOwner, (req, res) => {
    const id = String(req.params.id);
    const idx = db.users.findIndex((u) => String(u.id) === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    db.users.splice(idx, 1);
    db.stats.total_users = db.users.length;
    saveDb();
    res.json({ ok: true });
  });

  function resolveClientDeviceKey(req: Request): string {
    const bodyDeviceId =
      typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim().slice(0, 128) : '';
    if (bodyDeviceId) return bodyDeviceId;
    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
    const ip = req.ip || 'unknown';
    return `fp-${crypto.createHash('sha256').update(`${ip}|${ua}`).digest('hex').slice(0, 20)}`;
  }

  app.get('/api/terminal', (_req, res) => {
    const now = Date.now();
    const onlineDevices = db.users
      .filter((u) => Boolean(u.online && !u.isBlocked && now - u.lastSeen < 120_000))
      .map((u) => ({
        name: u.name,
        device: u.device,
        version: u.version,
        country: u.country,
        lastSeen: u.lastSeen,
      }));

    res.json({
      onlineCount: onlineDevices.length,
      totalDevices: db.users.length,
      dbBackend,
      uptimeSec: Math.round(process.uptime()),
      visits: db.stats.visits,
      downloads: db.stats.global_downloads,
      loves: db.stats.global_loves,
      ratings: db.stats.global_ratings,
      modsCount: db.mods.length,
      onlineDevices,
      logs: db.stats.logs.slice(0, 30),
    });
  });

  app.get('/api/stats', (_req, res) => {
    res.json({
      visits: db.stats.visits,
      global_downloads: db.stats.global_downloads,
      global_loves: db.stats.global_loves,
      global_ratings: db.stats.global_ratings,
      total_users: db.users.length,
      resetEpoch: db.stats.resetEpoch ?? 1,
      mods: db.stats.mods,
      logs: db.stats.logs,
    });
  });

  app.post('/api/stats/visit', (req, res) => {
    const deviceKey = resolveClientDeviceKey(req);
    const ledger = ensureDeviceLedger(db.stats.deviceLedger);
    db.stats.deviceLedger = ledger;

    const counted = recordUniqueDeviceVisit(ledger, deviceKey);
    if (counted) {
      db.stats.visits += 1;
      const userName =
        typeof req.body?.userName === 'string' ? req.body.userName.slice(0, 40) : 'Guest';
      pushLog('visit', `${userName} visited LMOD-FREE`);
      saveDb();
    }
    res.json({ ok: true, counted });
  });

  app.post('/api/stats/log', (req, res) => {
    const type = req.body?.type === 'register' ? 'register' : 'visit';
    const userName =
      typeof req.body?.userName === 'string' ? req.body.userName.slice(0, 40) : 'Guest';
    if (type === 'register') {
      pushLog('register', `${userName} connected`);
      saveDb();
    }
    res.json({ ok: true });
  });

  app.post('/api/stats/action/:type/:id', (req, res) => {
    const actionType = req.params.type;
    const modId = String(req.params.id);
    const mod = db.mods.find((m) => String(m.id) === modId);
    if (!mod) {
      res.status(404).json({ error: 'Mod not found.' });
      return;
    }

    if (!db.stats.mods[modId]) {
      db.stats.mods[modId] = { downloads: 0, loves: 0, ratings: 0 };
    }

    const userName =
      typeof req.body?.userName === 'string' ? req.body.userName.slice(0, 40) : 'Guest';
    const deviceKey = resolveClientDeviceKey(req);
    const ledger = ensureDeviceLedger(db.stats.deviceLedger);
    db.stats.deviceLedger = ledger;

    if (actionType === 'download') {
      if (!db.settings.downloadsEnabled) {
        res.status(403).json({ error: 'Downloads are temporarily disabled by Owner.' });
        return;
      }
      const counted = recordUniqueDeviceModAction(ledger, 'download', deviceKey, modId);
      if (counted) {
        db.stats.global_downloads += 1;
        db.stats.mods[modId].downloads += 1;
        pushLog('download', `${userName} downloaded "${mod.title}"`);
        saveDb();
      }
      res.json({ ok: true, counted });
      return;
    }

    if (actionType === 'love') {
      const counted = recordUniqueDeviceModAction(ledger, 'love', deviceKey, modId);
      if (counted) {
        db.stats.global_loves += 1;
        db.stats.mods[modId].loves += 1;
        pushLog('love', `${userName} loved "${mod.title}"`);
        saveDb();
      }
      res.json({ ok: true, counted });
      return;
    }

    if (actionType === 'rating') {
      const counted = recordUniqueDeviceModAction(ledger, 'rating', deviceKey, modId);
      if (counted) {
        db.stats.global_ratings += 1;
        db.stats.mods[modId].ratings += 1;
        pushLog('rating', `${userName} rated "${mod.title}"`);
        saveDb();
      }
      res.json({ ok: true, counted });
      return;
    }

    res.status(400).json({ error: 'Unsupported action type.' });
  });

  app.post('/api/stats/logs/clear', requireAdmin, (_req, res) => {
    db.stats.logs = [];
    saveDb();
    res.json({ ok: true });
  });

  app.post('/api/stats/reset/all', requireOwner, (_req, res) => {
    const removedZips = db.mods
      .map((m) => m.zipFile?.storedName)
      .filter((n): n is string => Boolean(n));
    db.mods = [];
    db.stats.visits = 0;
    db.stats.global_downloads = 0;
    db.stats.global_loves = 0;
    db.stats.global_ratings = 0;
    db.stats.mods = {};
    db.stats.logs = [];
    db.stats.deviceLedger = createEmptyDeviceLedger();
    db.stats.resetEpoch = (db.stats.resetEpoch ?? 1) + 1;
    for (const storedName of removedZips) {
      cleanupUnreferencedZip(storedName);
    }
    saveDb();
    res.json({ ok: true });
  });

  app.post('/api/stats/reset/:field', requireOwner, (req, res) => {
    const field = req.params.field;
    const allowed = [
      'visits',
      'visits_minus_one',
      'global_downloads',
      'global_loves_ratings',
      'mods',
    ];
    if (!allowed.includes(field)) {
      res.status(400).json({ error: 'Invalid reset field.' });
      return;
    }

    const ledger = ensureDeviceLedger(db.stats.deviceLedger);
    db.stats.deviceLedger = ledger;

    if (field === 'visits') {
      db.stats.visits = 0;
      ledger.visitedDevices = [];
      db.stats.resetEpoch = (db.stats.resetEpoch ?? 1) + 1;
    } else if (field === 'visits_minus_one') {
      db.stats.visits = Math.max(0, db.stats.visits - 1);
    } else if (field === 'global_downloads') {
      db.stats.global_downloads = 0;
      ledger.downloadedByDevice = {};
      db.stats.resetEpoch = (db.stats.resetEpoch ?? 1) + 1;
      for (const k of Object.keys(db.stats.mods)) {
        db.stats.mods[k].downloads = 0;
      }
    } else if (field === 'global_loves_ratings') {
      db.stats.global_loves = 0;
      db.stats.global_ratings = 0;
      ledger.lovedByDevice = {};
      ledger.ratedByDevice = {};
      db.stats.resetEpoch = (db.stats.resetEpoch ?? 1) + 1;
      for (const k of Object.keys(db.stats.mods)) {
        db.stats.mods[k].loves = 0;
        db.stats.mods[k].ratings = 0;
      }
    } else if (field === 'mods') {
      const removedZips = db.mods
        .map((m) => m.zipFile?.storedName)
        .filter((n): n is string => Boolean(n));
      db.mods = [];
      db.stats.mods = {};
      db.stats.resetEpoch = (db.stats.resetEpoch ?? 1) + 1;
      for (const storedName of removedZips) {
        cleanupUnreferencedZip(storedName);
      }
    }

    saveDb();
    res.json({ ok: true });
  });

  // ==========================================
  // Vite Middleware (Dev) or Static Dist (Prod / Render)
  // ==========================================
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`LMOD-FREE server running at http://0.0.0.0:${PORT} [db=${dbBackend}]`);
  });
  // Allow large 1 GB .zip uploads without premature HTTP socket timeout
  server.requestTimeout = 0;
}

startServer();
