// QA temporal: crea un dueño de prueba con datos, captura las pantallas y (con "cleanup") lo borra todo.
// Uso (desde scripts/qa, con `npm i --no-save playwright` hecho una vez):
//   node qa.mjs seed | node qa.mjs review | node qa.mjs cleanup
// Crea un dueño qa-temp-*@agendalo.test con negocio, citas y pagos usando la service role
// de .env.local, inyecta la sesión por cookie (sin teclear contraseñas) y captura 1440/390.
// Supabase rechaza @agendalo.test en signUp público: los clientes se crean con la admin API.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { chromium } from "playwright";

const APP = path.resolve(import.meta.dirname, "../..");
const req = createRequire(`${APP}/package.json`);
const { createClient } = req("@supabase/supabase-js");
const { createServerClient } = req("@supabase/ssr");

const env = Object.fromEntries(
  fs.readFileSync(`${APP}/.env.local`, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")]; })
);
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const STATE = path.resolve("qa-state.json"); // ids + password temporal (solo en scratchpad)
const BASE = "http://localhost:3000";
const ok = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

async function seed() {
  const tag = crypto.randomBytes(3).toString("hex");
  const password = crypto.randomBytes(18).toString("base64url");
  const mk = async (email, full_name, pw) =>
    ok(await admin.auth.admin.createUser({ email, password: pw ?? crypto.randomBytes(18).toString("base64url"), email_confirm: true, user_metadata: { full_name } }), "createUser").user;

  const owner = await mk(`qa-temp-${tag}@agendalo.test`, "Dueña de Prueba QA", password);
  // Segundo dueño sin negocio, para ver el onboarding.
  const fresh = await mk(`qa-temp-${tag}-nuevo@agendalo.test`, "Dueño Nuevo QA", password);
  const clients = [];
  for (const [n, name] of [["c1", "María Altagracia Rodríguez de la Cruz"], ["c2", "Luis Peña"], ["c3", "Ana"]])
    clients.push(await mk(`qa-temp-${tag}-${n}@agendalo.test`, name));

  const biz = ok(await admin.from("businesses").insert({
    owner_id: owner.id, name: "Barbería QA Temporal", slug: `qa-temp-${tag}`,
    description: "Negocio de prueba temporal (se borra al terminar).", phone: "809-555-0100",
    email: owner.email, address: "Calle El Conde 101, Zona Colonial", timezone: "America/Santo_Domingo", currency: "DOP",
  }).select().single(), "business");

  const now = new Date();
  ok(await admin.from("subscriptions").insert({ business_id: biz.id, plan: "pro", status: "active",
    current_period_start: now.toISOString(), current_period_end: new Date(+now + 30 * 864e5).toISOString() }), "sub");
  ok(await admin.from("availability").insert([1, 2, 3, 4, 5, 6].map((d) => ({ business_id: biz.id, day_of_week: d,
    start_time: "09:00", end_time: d === 6 ? "14:00" : "18:00", is_active: true }))), "availability");
  const services = ok(await admin.from("services").insert([
    { business_id: biz.id, name: "Corte clásico", description: "Corte con máquina y tijera", duration_minutes: 30, price: 500, currency: "DOP", is_active: true },
    { business_id: biz.id, name: "Corte + barba con toalla caliente y perfilado completo", duration_minutes: 60, price: 1200, currency: "DOP", is_active: true },
    { business_id: biz.id, name: "Tinte", duration_minutes: 90, price: 2500, currency: "DOP", is_active: false },
  ]).select(), "services");
  const emps = ok(await admin.from("employees").insert([
    { business_id: biz.id, name: "Carlos Méndez", email: `qa-temp-${tag}-emp1@agendalo.test`, phone: "809-555-0101", specialty: "Barbería" },
    { business_id: biz.id, name: "Yokasta Batista", specialty: "Color" },
  ]).select(), "employees");
  ok(await admin.from("business_payment_methods").insert([
    { business_id: biz.id, type: "transfer", is_enabled: true, bank_name: "Banco Popular", account_holder: "Barbería QA", account_number: "000-000000-0" },
    { business_id: biz.id, type: "paypal", is_enabled: true, paypal_conversion_rate: 60 },
  ]), "payment methods");

  // Citas alrededor de hoy (fecha local RD).
  const day = (off) => { const d = new Date(Date.now() - 4 * 36e5 + off * 864e5); return d.toISOString().slice(0, 10); };
  const add = (t, m) => { const [h, mm] = t.split(":").map(Number); const x = h * 60 + mm + m; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
  const rows = [
    [0, "10:00", 0, 0, 0, "confirmed"], [0, "11:30", 1, 1, 1, "pending"], [0, "15:00", 0, 2, null, "confirmed"],
    [1, "09:00", 1, 0, 1, "pending"], [2, "16:00", 0, 1, 0, "confirmed"], [-1, "10:00", 0, 2, 0, "completed"],
    [-2, "12:00", 1, 0, 1, "cancelled"], [-3, "09:30", 0, 1, 0, "completed"],
  ].map(([off, t, s, c, e, status]) => ({
    business_id: biz.id, service_id: services[s].id, client_id: clients[c].id, employee_id: e === null ? null : emps[e].id,
    date: day(off), start_time: t, end_time: add(t, services[s].duration_minutes), status,
    cancel_token: crypto.randomBytes(16).toString("hex"),
  }));
  rows[1].deposit_amount = 600; rows[1].deposit_status = "unpaid";
  rows[4].deposit_amount = 250; rows[4].deposit_status = "paid";
  const appts = ok(await admin.from("appointments").insert(rows).select(), "appointments");
  ok(await admin.from("payments").insert([
    { business_id: biz.id, appointment_id: appts[5].id, amount: 500, currency: "DOP", method: "transfer", status: "completed", is_deposit: false },
    { business_id: biz.id, appointment_id: appts[7].id, amount: 20, currency: "USD", method: "paypal", status: "completed", paypal_transaction_id: "QA-TEST-1", is_deposit: false },
    { business_id: biz.id, appointment_id: appts[4].id, amount: 250, currency: "DOP", method: "transfer", status: "completed", is_deposit: true },
    { business_id: biz.id, appointment_id: appts[6].id, amount: 1200, currency: "DOP", method: "transfer", status: "refunded", is_deposit: false },
  ]), "payments");

  fs.writeFileSync(STATE, JSON.stringify({ tag, password, owner: owner.id, fresh: fresh.id, ownerEmail: owner.email, freshEmail: fresh.email,
    clients: clients.map((c) => c.id), business: biz.id, slug: biz.slug }, null, 2));
  console.log(`Sembrado: negocio /${biz.slug}, 8 citas, 3 servicios, 2 empleados, 4 pagos.`);
}

export async function sessionCookies(email, password) {
  const jar = new Map();
  const sb = createServerClient(URL_, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (cs) => cs.forEach((c) => jar.set(c.name, c.value)) },
  });
  ok(await sb.auth.signInWithPassword({ email, password }), "signIn");
  return [...jar].map(([name, value]) => ({ name, value, domain: "localhost", path: "/", httpOnly: false, secure: false, sameSite: "Lax" }));
}

async function shoot(ctx, routes, label, errors) {
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(`[${label}] ${page.url()} :: ${m.text().slice(0, 240)}`));
  page.on("pageerror", (e) => errors.push(`[${label}] ${page.url()} :: PAGEERROR ${e.message.slice(0, 240)}`));
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const r of routes) {
      const name = r.replace(/[/?=&]/g, "_").replace(/^_/, "") || "root";
      await page.goto(`${BASE}/${r}`, { waitUntil: "networkidle", timeout: 60_000 }).catch((e) => errors.push(`goto ${r}: ${e.message}`));
      await page.waitForTimeout(1200);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      console.log(`${label} ${w} /${r} -> ${new URL(page.url()).pathname}${overflow > 0 ? `  ⚠ overflowX=${overflow}` : ""}`);
      await page.screenshot({ path: `shots/${label}-${name}-${w}.png`, fullPage: true });
    }
  }
  await page.close();
}

async function review() {
  const s = JSON.parse(fs.readFileSync(STATE, "utf8"));
  fs.mkdirSync("shots", { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  const owner = await browser.newContext();
  await owner.addCookies(await sessionCookies(s.ownerEmail, s.password));
  await shoot(owner, ["overview", "calendar", "appointments", "clients", "services", "employees", "payments", "billing", "settings"], "dueno", errors);
  const fresh = await browser.newContext();
  await fresh.addCookies(await sessionCookies(s.freshEmail, s.password));
  await shoot(fresh, ["overview", "onboarding"], "nuevo", errors);
  const anon = await browser.newContext();
  await shoot(anon, [s.slug, `${s.slug}/book`], "publico", errors);
  await browser.close();
  console.log("\nERRORES DE CONSOLA:\n" + (errors.join("\n") || "(ninguno)"));
}

async function cleanup() {
  // Borra todo lo creado por este script: negocios qa-temp-* y usuarios qa-temp-*@agendalo.test.
  ok(await admin.from("businesses").delete().like("slug", "qa-temp-%"), "delete business");
  const users = ok(await admin.from("users").select("id,email").like("email", "qa-temp-%@agendalo.test"), "list users");
  for (const u of users) ok(await admin.auth.admin.deleteUser(u.id), `delete user ${u.email}`);
  const left = ok(await admin.from("users").select("id").like("email", "qa-temp-%@agendalo.test"), "check users");
  const leftBiz = ok(await admin.from("businesses").select("id").like("slug", "qa-temp-%"), "check biz");
  console.log(`Limpieza: borrados ${users.length} usuarios; restantes usuarios=${left.length}, negocios=${leftBiz.length}`);
  fs.rmSync(STATE, { force: true });
}

const cmd = process.argv[1]?.endsWith("qa.mjs") ? process.argv[2] : null;
if (cmd) await ({ seed, review, cleanup }[cmd] ?? (() => { throw new Error("usa seed|review|cleanup"); }))();
