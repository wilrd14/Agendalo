import { z } from "zod";
import { EMPLOYEE_LIMITS } from "@/lib/plans";

const clean = (max: number) => z.string().trim().max(max);
const required = (max: number) => clean(max).min(1);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const reserved = new Set([
  "api", "auth", "login", "register", "forgot-password", "reset-password",
  "onboarding", "overview", "appointments", "calendar", "services", "employees",
  "clients", "settings", "payments", "billing", "history", "paypal-return", "paypal-cancel",
  "terminos", "privacidad", "cancelar", "verify-email",
]);

export const businessInput = z.object({
  name: required(100),
  slug: z.string().trim().min(2).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .refine((slug) => !reserved.has(slug), "Ese enlace está reservado."),
  description: clean(500),
  phone: clean(35).min(7),
  address: clean(200),
});
export const hoursInput = z.array(z.object({
  day: z.number().int().min(0).max(6),
  start: time,
  end: time,
}).refine(({ start, end }) => start < end, "La hora de cierre debe ser posterior a la de apertura."))
  .max(7).refine((hours) => new Set(hours.map((row) => row.day)).size === hours.length);
export const employeeInput = z.object({
  name: required(100),
  specialty: clean(100),
});
export const serviceInput = z.object({
  name: required(100),
  duration: z.number().int().min(5).max(1440),
  price: z.number().min(0).max(99_999_999.99)
    .refine((price) => Math.abs(price * 100 - Math.round(price * 100)) < 0.000001),
});
export const transferInput = z.object({
  bankName: required(100),
  holder: required(120),
  number: required(50),
  notes: clean(500),
});
export const paypalEmailInput = z.string().trim().max(254).email();

export const onboardingInput = z.object({
  plan: z.enum(["basic", "pro"]),
  business: businessInput,
  hours: hoursInput,
  employees: z.array(employeeInput).min(1).max(EMPLOYEE_LIMITS.pro),
  services: z.array(serviceInput).min(1).max(30),
  paypalEmail: paypalEmailInput.nullable(),
  transfer: transferInput.nullable(),
}).superRefine((value, ctx) => {
  if (value.employees.length > EMPLOYEE_LIMITS[value.plan]) {
    ctx.addIssue({ code: "custom", path: ["employees"], message: "El equipo supera el límite del plan." });
  }
  if (value.plan !== "pro" && value.paypalEmail) {
    ctx.addIssue({ code: "custom", path: ["paypalEmail"], message: "PayPal solo está disponible en Pro." });
  }
});

export type OnboardingInput = z.infer<typeof onboardingInput>;
