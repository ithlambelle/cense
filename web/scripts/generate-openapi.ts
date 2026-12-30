import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
} from "@asteasolutions/zod-to-openapi";
import { stringify } from "yaml";
import { z } from "zod";

import {
  applicationDetailSchema,
  applicationSchema,
  cardSchema,
  createApplicationSchema,
  issuerClickSchema,
  quizDraftSchema,
  recommendationSchema,
  saveQuizSchema,
  updateApplicationSchema,
} from "../src/lib/api/schemas";
import { budgetLineKeySchema, budgetMonthSchema, budgetSchema, lineTransactionsSchema, saveBudgetLineSchema } from "../src/lib/api/budget";
import { askPennySchema, pennyReplySchema } from "../src/lib/api/penny";
import { EMAIL_CODE_PATTERN } from "../src/lib/auth/email-code";
import { planNameSchema, planProgressSchema, planStepNameSchema, planStepSchema } from "../src/lib/api/plans";
import {
  createReapplyReminderSchema,
  markRemindersReadSchema,
  reminderConfirmationSchema,
  reminderSchema,
  snoozeReminderSchema,
  reminderSettingsSchema,
  savedReapplyReminderSchema,
  updateReminderSettingsSchema,
} from "../src/lib/api/reminders";
import { privacySettingsSchema, updatePrivacySettingsSchema } from "../src/lib/api/privacy";
import { acceptGoalPlanSchema, removedGoalSchema, savedGoalSchema, saveGoalSchema } from "../src/lib/api/goals";
import {
  accountCountedSchema,
  bankChoiceSchema,
  createBankLinkSchema,
  linkTokenSchema,
  safeToSpendSchema,
  bankFindingsSchema,
  answeredPaychecksSchema,
  payerKeySchema,
  saveLeastIncomeSchema,
  savePaycheckAnswerSchema,
  saveSafeToSpendAnswersSchema,
} from "../src/lib/api/safe-to-spend";
import { saveCorrectionSchema, spendingKeySchema, spendingSchema } from "../src/lib/api/spending";
import {
  passwordCredentialsSchema,
  passwordResetRequestSchema,
  passwordSignInSchema,
  passwordSignUpConfirmSchema,
  passwordUpdateSchema,
  resetLinkSchema,
} from "../src/lib/api/password";

const registry = new OpenAPIRegistry();
const errorSchema = registry.register("ApiError", z.strictObject({
  error: z.strictObject({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
}));
const cardContract = registry.register("Card", cardSchema);
const quizDraftContract = registry.register("QuizDraft", quizDraftSchema);
const applicationContract = registry.register("Application", applicationSchema);
const applicationDetailContract = registry.register("ApplicationDetail", applicationDetailSchema);
const recommendationContract = registry.register("Recommendation", recommendationSchema);

const json = (schema: z.ZodType) => ({
  "application/json": { schema },
});
const body = (schema: z.ZodType) => ({ content: json(schema) });
const ok = (schema: z.ZodType) => ({ description: "Success", content: json(schema) });
const failure = (description: string) => ({ description, content: json(errorSchema) });
const protectedResponses = {
  401: failure("Sign-in required"),
  503: failure("Data unavailable"),
};

registry.registerPath({
  method: "get", path: "/health", operationId: "getHealth", summary: "Check API availability",
  responses: { 200: ok(z.strictObject({ status: z.literal("ok"), service: z.literal("cense-api") })), 500: failure("Service unavailable") },
});
registry.registerPath({
  method: "post", path: "/auth/email", operationId: "sendEmailCode", summary: "Send an email code (6 digits, or 8 if Supabase is set to 8)",
  request: { body: body(z.strictObject({ email: z.email() })) },
  responses: { 200: ok(z.strictObject({ status: z.literal("code_sent") })), 400: failure("Invalid email"), 429: failure("Too many codes sent to this email or from this address (rate_limited)"), 502: failure("Email service unavailable") },
});
registry.registerPath({
  method: "post", path: "/auth/email/verify", operationId: "verifyEmailCode", summary: "Verify an email code and create a session",
  description: "When this code is what confirms the account, any password set before it is replaced with a random one and other sessions end.",
  request: { body: body(z.strictObject({ email: z.email(), code: z.string().regex(EMAIL_CODE_PATTERN) })) },
  responses: { 200: ok(z.strictObject({ status: z.literal("signed_in") })), 400: failure("Invalid request"), 401: failure("Wrong or expired code (invalid_code), or 5 tries on this code since it was sent (code_used_up: send a new code)"), 429: failure("Too many code checks, or too many wrong codes from this address (rate_limited)"), 502: failure("Account could not be secured"), 503: failure("The limits could not be checked (sign_in_busy)") },
});
registry.registerPath({
  method: "post", path: "/auth/password/signup", operationId: "signUpWithPassword", summary: "Create an optional password account",
  request: { body: body(passwordCredentialsSchema) },
  responses: { 200: ok(z.strictObject({ status: z.enum(["signed_in", "check_email"]) })), 400: failure("Invalid request"), 429: failure("Too many emails to this address or from this address (rate_limited)"), 502: failure("Sign-up unavailable") },
});
registry.registerPath({
  method: "post", path: "/auth/password/signup/confirm", operationId: "confirmPasswordSignUp", summary: "Confirm a password sign-up with the emailed code and set its password",
  description: "Sets the chosen password and ends other sessions only when this code is what confirms the account. An account confirmed earlier keeps its password and sessions, and `passwordChanged` is false.",
  request: { body: body(passwordSignUpConfirmSchema) },
  responses: { 200: ok(z.strictObject({ status: z.literal("signed_in"), passwordChanged: z.boolean() })), 400: failure("Invalid request"), 401: failure("Wrong or expired code (invalid_code), or 5 tries on this code since it was sent (code_used_up: send a new code)"), 429: failure("Too many code checks, or too many wrong codes from this address (rate_limited)"), 502: failure("Password could not be set"), 503: failure("The limits could not be checked (sign_in_busy)") },
});
registry.registerPath({
  method: "post", path: "/auth/password/signin", operationId: "signInWithPassword", summary: "Sign in with an existing password",
  request: { body: body(passwordSignInSchema) },
  responses: { 200: ok(z.strictObject({ status: z.literal("signed_in") })), 400: failure("Invalid request"), 401: failure("Incorrect credentials"), 403: failure("Email not confirmed"), 429: failure("Too many tries for this email or from this address (rate_limited)"), 503: failure("The limits could not be checked (sign_in_busy)") },
});
registry.registerPath({
  method: "post", path: "/auth/password/reset", operationId: "requestPasswordReset", summary: "Send a password reset email",
  request: { body: body(passwordResetRequestSchema) },
  responses: { 200: ok(z.strictObject({ status: z.literal("check_email") })), 400: failure("Invalid request"), 429: failure("Too many emails to this address or from this address (rate_limited)"), 502: failure("Email service unavailable") },
});
registry.registerPath({
  method: "get", path: "/auth/password/reset/verify", operationId: "openPasswordResetLink", summary: "Forward an older reset link to the confirm screen",
  description: "Verifies nothing: opening a link never signs anyone in. Redirects to /reset-password/confirm with the same token_hash or code.",
  request: { query: z.object({ token_hash: z.string().optional(), code: z.string().optional() }) },
  responses: { 303: { description: "Redirect to /reset-password/confirm" } },
});
registry.registerPath({
  method: "post", path: "/auth/password/reset/verify", operationId: "verifyPasswordReset", summary: "Verify a password reset link from the confirm screen's button",
  description: "Starts the reset session. Refused with 409 `signed_in_as_other` when a different account is signed in in this browser, whose session is left as it was.",
  request: { body: body(resetLinkSchema) },
  responses: {
    200: ok(z.strictObject({ status: z.literal("verified") })),
    400: failure("Invalid request"),
    401: failure("Link expired or already used (invalid_link)"),
    409: failure("Another account is signed in here (signed_in_as_other)"),
    429: failure("Too many tries from this address (rate_limited)"),
    503: failure("Could not tell who is signed in here (session_check_failed)"),
  },
});
registry.registerPath({
  method: "post", path: "/auth/password/reset/confirm", operationId: "confirmPasswordReset", summary: "Set a password with an authenticated reset session",
  security: [{ studentSession: [] }],
  request: { body: body(passwordUpdateSchema) },
  responses: { 200: ok(z.strictObject({ status: z.literal("password_updated") })), 400: failure("Invalid request"), 401: failure("Reset session required"), 403: failure("Recovery session required"), 502: failure("Password update failed") },
});
registry.registerPath({
  method: "get", path: "/auth/google", operationId: "startGoogleSignIn", summary: "Start Google sign-in",
  request: { query: z.object({ next: z.string().optional() }) },
  responses: { 303: { description: "Redirect to Google" }, 502: failure("Google sign-in unavailable") },
});
registry.registerPath({
  method: "get", path: "/auth/google/callback", operationId: "finishGoogleSignInOnCense",
  summary: "Finish Google sign-in that returned to Cense's own address (when GOOGLE_OAUTH_CLIENT_ID is set)",
  request: { query: z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() }) },
  responses: { 303: { description: "Redirect to the app, or to /sign-in with ?error=cancelled or ?error=callback" } },
});
registry.registerPath({
  method: "get", path: "/auth/callback", operationId: "finishGoogleSignIn", summary: "Finish Google sign-in",
  request: { query: z.object({ code: z.string().optional(), next: z.string().optional() }) },
  responses: { 303: { description: "Redirect to the app" }, 400: failure("Missing or invalid code") },
});
registry.registerPath({
  method: "post", path: "/auth/logout", operationId: "logOut", summary: "End the session",
  responses: { 200: ok(z.strictObject({ status: z.literal("signed_out") })), 502: failure("Sign-out failed") },
});
registry.registerPath({
  method: "get", path: "/me", operationId: "getMe", summary: "Get the signed-in student",
  security: [{ studentSession: [] }],
  responses: { 200: ok(z.strictObject({ id: z.uuid(), email: z.email().nullable() })), 401: failure("Sign-in required") },
});
registry.registerPath({
  method: "delete", path: "/me", operationId: "deleteMe", summary: "Delete my account",
  description: "Deletes the student's PostHog person with its events and recordings (where analytics runs), then the account and saved data, then signs out. Encrypted Plaid tokens and their encryption bindings are queued atomically with account deletion for the daily cleanup job, so a Plaid outage does not block deletion. A missing cleanup migration refuses deletion before any external work.",
  security: [{ studentSession: [] }],
  responses: {
    204: { description: "Deleted and signed out" },
    401: failure("Sign-in required"),
    502: failure("Deletion failed"),
    503: failure("Deletion not available"),
  },
});
registry.registerPath({
  method: "get", path: "/me/privacy", operationId: "getPrivacySettings", summary: "Read the Analytics switch",
  security: [{ studentSession: [] }],
  responses: { 200: ok(privacySettingsSchema), 404: failure("Profile not found"), ...protectedResponses },
});
registry.registerPath({
  method: "patch", path: "/me/privacy", operationId: "updatePrivacySettings", summary: "Turn analytics and session recordings on or off",
  security: [{ studentSession: [] }],
  request: { body: body(updatePrivacySettingsSchema) },
  responses: { 200: ok(privacySettingsSchema), 400: failure("Invalid setting"), 404: failure("Profile not found"), ...protectedResponses },
});
registry.registerPath({
  method: "put", path: "/me/welcome", operationId: "markWelcomed", summary: "Mark the first sign-in welcome as seen",
  description: "Saves when the student tapped Let's go on the welcome (profiles.welcomed_at), so sign-in never shows it again. Keeps the first time; a repeat changes nothing.",
  security: [{ studentSession: [] }],
  responses: { 204: { description: "Welcome marked as seen" }, 404: failure("Profile not found"), ...protectedResponses },
});
registry.registerPath({
  method: "put", path: "/me/budget-check", operationId: "markBudgetChecked", summary: "Mark last month's budget as checked",
  description: "Saves when the student tapped Looks right after Penny read their bank (profiles.budget_checked_at), for Home's next step. Each tap saves the latest time.",
  security: [{ studentSession: [] }],
  responses: { 204: { description: "Budget marked as checked" }, 404: failure("Profile not found"), ...protectedResponses },
});
registry.registerPath({
  method: "put", path: "/me/goal", operationId: "saveGoal", summary: "Save the student's goal, replacing any they had",
  description: "The date is optional, from today to 30 years out; left out or null, it is fixed at 6 months from the save. The monthly amount (the amount over the whole months left, rounded up to the cent) is fixed at the save too, and kept when the same amount and date are saved again. 409 goal_does_not_fit, with nothing saved, when safe to spend v2 found the student's pay and the monthly amount is more than a month leaves after their bills (details: monthlyCents, fitsCents); with no pay found the goal is not judged.",
  security: [{ studentSession: [] }],
  request: { body: body(saveGoalSchema) },
  responses: { 200: ok(savedGoalSchema), 400: failure("Invalid goal"), 409: failure("The goal needs more a month than fits after the student's bills (goal_does_not_fit)"), ...protectedResponses },
});
registry.registerPath({
  method: "post", path: "/me/goal/accept", operationId: "acceptGoalPlan", summary: "Accept the goal's plan: its monthly amount becomes the set-aside",
  description: "Sends the monthly amount the screen showed. Writes only bank_links.set_aside_cents (through accept_goal_plan()), never the bill answers. 409 plan_changed when the goal was saved again since (the screen reloads the plan), 409 nothing_to_set_aside for a plan that sets nothing aside (Pay off my card), 409 goal_does_not_fit when the amount is more than a month leaves after the student's bills (as PUT /me/goal), 404 not_found with no goal, 404 not_linked with no bank, 400 too_much past $100,000 a month.",
  security: [{ studentSession: [] }],
  request: { body: body(acceptGoalPlanSchema) },
  responses: { 204: { description: "Plan accepted" }, 400: failure("Invalid amount, or more than a set-aside can be (too_much)"), 404: failure("No goal or no bank linked"), 409: failure("The plan changed, there is nothing to set aside, or it does not fit after the bills"), ...protectedResponses },
});
registry.registerPath({
  method: "delete", path: "/me/goal", operationId: "deleteGoal", summary: "Remove the student's goal",
  description: "Answers 200 whether or not there was one. The set-aside is cleared with it only when it still holds what Accept plan wrote (remove_goal()); one the student changed since stays.",
  security: [{ studentSession: [] }],
  responses: { 200: ok(removedGoalSchema), ...protectedResponses },
});
registry.registerPath({
  method: "get", path: "/cards", operationId: "listCards", summary: "List curated student cards",
  responses: { 200: ok(z.strictObject({ cards: z.array(cardContract) })), 503: failure("Catalog unavailable") },
});
registry.registerPath({
  method: "get", path: "/cards/{id}", operationId: "getCard", summary: "Get a card",
  request: { params: z.object({ id: z.string() }) },
  responses: { 200: ok(cardContract), 404: failure("Card not found") },
});
registry.registerPath({
  method: "get", path: "/quiz", operationId: "getQuiz", summary: "Get saved quiz progress",
  security: [{ studentSession: [] }],
  responses: { 200: ok(quizDraftContract), ...protectedResponses },
});
registry.registerPath({
  method: "put", path: "/quiz", operationId: "saveQuiz", summary: "Save partial quiz progress",
  security: [{ studentSession: [] }],
  request: { body: body(saveQuizSchema) },
  responses: { 200: ok(quizDraftContract), 400: failure("Invalid quiz answers"), ...protectedResponses },
});
registry.registerPath({
  method: "get", path: "/applications", operationId: "listApplications", summary: "List application status records",
  security: [{ studentSession: [] }],
  responses: { 200: ok(z.strictObject({ applications: z.array(applicationContract) })), ...protectedResponses },
});
registry.registerPath({
  method: "post", path: "/applications", operationId: "createApplication", summary: "Record a self-reported application or owned card",
  security: [{ studentSession: [] }],
  request: { body: body(createApplicationSchema) },
  description: "409 already_exists when the card is already tracked as applied or approved; 409 limit_reached at the card limit (25 records per student, kept for good).",
  responses: { 201: ok(applicationContract), 400: failure("Invalid application"), 409: failure("Already exists, or the card limit is reached"), ...protectedResponses },
});
registry.registerPath({
  method: "patch", path: "/applications/{id}", operationId: "updateApplication",
  summary: "Update a tracked card: status, credit limit, denial reason and note, autopay, closing and due days",
  description: "Any of the fields, at least one. A credit limit and the closing and due days need an approved card, a denial reason and note a rejected one. Saving the days, status or autopay re-plans the card's reminders.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ id: z.uuid() }), body: body(updateApplicationSchema) },
  responses: { 200: ok(applicationDetailContract), 400: failure("Invalid update"), 404: failure("Application not found"), 409: failure("Already exists"), ...protectedResponses },
});
registry.registerPath({
  method: "get", path: "/applications/{id}", operationId: "getApplication", summary: "Read one tracked card with its denial reason, autopay and closing and due days",
  security: [{ studentSession: [] }],
  request: { params: z.object({ id: z.uuid() }) },
  responses: { 200: ok(applicationDetailContract), 400: failure("Invalid application ID"), 404: failure("Application not found"), ...protectedResponses },
});
registry.registerPath({
  method: "delete", path: "/applications/{id}", operationId: "deleteApplication",
  summary: "Remove a card the student added themselves, with its reminders and setup steps",
  description: "Only a card added with I already have a card (source added). Someone else's card answers 404, the same as a missing one. A card applied for through Cense answers 409 not_removable: it is the record of what the issuer decided.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ id: z.uuid() }) },
  responses: { 204: { description: "Removed" }, 400: failure("Invalid application ID"), 404: failure("Application not found"), 409: failure("Applied for through Cense, so not removable"), ...protectedResponses },
});
const planStepContract = registry.register("PlanStep", planStepSchema);
const planParams = z.object({ id: z.uuid(), plan: planNameSchema });
registry.registerPath({
  method: "get", path: "/applications/{id}/plans/{plan}", operationId: "getPlanProgress",
  summary: "Read the finished steps of a first-month or denial plan",
  security: [{ studentSession: [] }],
  request: { params: planParams },
  responses: { 200: ok(registry.register("PlanProgress", planProgressSchema)), 400: failure("Invalid application ID"), 404: failure("Application or plan not found"), ...protectedResponses },
});
registry.registerPath({
  method: "put", path: "/applications/{id}/plans/{plan}/steps/{step}", operationId: "completePlanStep",
  summary: "Mark a plan step done (doing it again keeps the first time)",
  security: [{ studentSession: [] }],
  request: { params: planParams.extend({ step: planStepNameSchema }) },
  responses: {
    200: ok(planStepContract), 201: ok(planStepContract), 400: failure("Invalid application ID"),
    404: failure("Application or plan step not found"), 409: failure("Plan not available for this application status"), ...protectedResponses,
  },
});
registry.registerPath({
  method: "delete", path: "/applications/{id}/plans/{plan}/steps/{step}", operationId: "undoPlanStep",
  summary: "Undo a plan step",
  security: [{ studentSession: [] }],
  request: { params: planParams.extend({ step: planStepNameSchema }) },
  responses: { 204: { description: "Undone" }, 400: failure("Invalid application ID"), 404: failure("Application or plan step not found"), ...protectedResponses },
});
const reminderContract = registry.register("Reminder", reminderSchema);
const reminderSettingsContract = registry.register("ReminderSettings", reminderSettingsSchema);
const savedReapplyReminderContract = registry.register("SavedReapplyReminder", savedReapplyReminderSchema);
const reminderConfirmationContract = registry.register("ReminderConfirmation", reminderConfirmationSchema);
registry.registerPath({
  method: "post", path: "/applications/{id}/reminder-confirmation", operationId: "confirmPaymentReminders",
  summary: "Email the student a confirmation of an approved card's payment reminders",
  description: "Called after the card's statement and due days are saved. The email names each reminder the daily job will send for the card and the card's next dates, read from the reminders the database scheduled, never a send day. One email per save of the days (keyed to the card's updated_at). confirmation is sent, skipped (no reminder on, emails off or not set up) or failed.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: ok(reminderConfirmationContract), 400: failure("Invalid application ID"), 404: failure("Application not found"),
    409: failure("Card not approved, or its days are not saved"), ...protectedResponses,
  },
});
registry.registerPath({
  method: "get", path: "/reminders", operationId: "listReminders",
  summary: "List the student's reminders, sent and upcoming",
  security: [{ studentSession: [] }],
  responses: { 200: ok(z.strictObject({ reminders: z.array(reminderContract) })), ...protectedResponses },
});
registry.registerPath({
  method: "post", path: "/reminders", operationId: "createReapplyReminder",
  summary: "Set the reapply reminder for a denied application (replaces an unsent one)",
  description: "The day must be tomorrow to a year from now on the student's calendar. The answer carries the day as remindOn, and confirmation says whether the confirmation email was sent, skipped (emails off or not set up) or failed.",
  security: [{ studentSession: [] }],
  request: { body: body(createReapplyReminderSchema) },
  responses: {
    201: ok(savedReapplyReminderContract), 400: failure("Invalid day or application not denied"),
    404: failure("Application not found"), 409: failure("Already sent"), ...protectedResponses,
  },
});
registry.registerPath({
  method: "post", path: "/reminders/{id}/acted", operationId: "markReminderActed",
  summary: "Mark a sent reminder acted on (keeps the first time)",
  security: [{ studentSession: [] }],
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: ok(reminderContract), 400: failure("Invalid reminder ID"), 404: failure("Reminder not found"),
    409: failure("Reminder not sent yet"), ...protectedResponses,
  },
});
registry.registerPath({
  method: "post", path: "/reminders/{id}/snooze", operationId: "snoozeReminder",
  summary: "Snooze a sent reminder: tomorrow morning, in 2 days, or the day before it is due",
  description: "Each choice is 9:00 on the student's calendar, worked out by the server. A choice past the reminder's due date, or already gone, is refused with past_due.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ id: z.uuid() }), body: body(snoozeReminderSchema) },
  responses: {
    200: ok(reminderContract), 400: failure("Invalid reminder ID or choice"), 404: failure("Reminder not found"),
    409: failure("Not sent yet, already done, or past the due date"), ...protectedResponses,
  },
});
registry.registerPath({
  method: "post", path: "/reminders/{id}/dismiss", operationId: "dismissReminder",
  summary: "Dismiss a sent reminder for the rest of its billing cycle (keeps the first time)",
  security: [{ studentSession: [] }],
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: ok(reminderContract), 400: failure("Invalid reminder ID"), 404: failure("Reminder not found"),
    409: failure("Reminder not sent yet"), ...protectedResponses,
  },
});
registry.registerPath({
  method: "post", path: "/reminders/read", operationId: "markRemindersRead",
  summary: "Mark all of the student's sent reminders read",
  security: [{ studentSession: [] }],
  responses: { 200: ok(registry.register("MarkRemindersRead", markRemindersReadSchema)), ...protectedResponses },
});
registry.registerPath({
  method: "get", path: "/me/reminder-settings", operationId: "getReminderSettings",
  summary: "Read the student's reminder settings",
  security: [{ studentSession: [] }],
  responses: { 200: ok(reminderSettingsContract), 404: failure("Profile not found"), ...protectedResponses },
});
registry.registerPath({
  method: "patch", path: "/me/reminder-settings", operationId: "updateReminderSettings",
  summary: "Turn reminder kinds, or all reminder emails, on or off",
  description: "Turning a kind off removes its unsent reminders; turning it on schedules them again. emailsOn false stops every reminder email.",
  security: [{ studentSession: [] }],
  request: { body: body(updateReminderSettingsSchema) },
  responses: { 200: ok(reminderSettingsContract), 400: failure("Invalid settings"), 404: failure("Profile not found"), ...protectedResponses },
});
// id and clickedAt are null when the click was not recorded.
const issuerClickContract = registry.register("IssuerClick", z.strictObject({
  id: z.uuid().nullable(), cardId: z.string(), kind: z.enum(["preapproval", "apply"]),
  url: z.url(), clickedAt: z.iso.datetime({ offset: true }).nullable(),
}));
registry.registerPath({
  method: "post", path: "/issuer-clicks", operationId: "recordIssuerClick", summary: "Record an issuer link click",
  description: "201 with the saved click. When the click cannot be recorded (at most 50 per student a day, or the database is unavailable), 200 with the same address and a null id and clickedAt: the student still goes to the issuer.",
  security: [{ studentSession: [] }],
  request: { body: body(issuerClickSchema) },
  responses: {
    201: ok(issuerClickContract),
    200: ok(issuerClickContract),
    400: failure("Invalid request"), 404: failure("Card not found"),
    409: failure("No preapproval link"), ...protectedResponses,
  },
});
const pennyReplyContract = registry.register("PennyReply", pennyReplySchema);
registry.registerPath({
  method: "post", path: "/penny", operationId: "askPenny",
  summary: "Ask Penny one typed question",
  description: "Answered from Penny's checked answers, with the source; personal details are removed before the model sees it, and nothing about the question is stored. A question about safe to spend is explained from the student's own numbers (kind explained), with no model call and nothing counted. A tapped question never calls this: its checked answer ships with the app. Each student may ask 20 a day and all students 300 (429 penny_limit). 503 penny_unavailable when the model cannot answer.",
  security: [{ studentSession: [] }],
  request: { body: body(askPennySchema) },
  responses: {
    200: ok(pennyReplyContract), 400: failure("Empty or too long"),
    429: failure("Daily limit reached"), ...protectedResponses,
  },
});
registry.registerPath({
  method: "get", path: "/recommendations/latest", operationId: "getLatestRecommendation",
  summary: "Read the latest server-generated recommendation",
  security: [{ studentSession: [] }],
  responses: { 200: ok(recommendationContract), 404: failure("No saved recommendation"), ...protectedResponses },
});

// Safe to spend on a Plaid sandbox bank (US-12). The access token stays on
// the server; these answers never carry it or any Plaid response.
const safeToSpendContract = registry.register("SafeToSpend", safeToSpendSchema);
const safeToSpendResponses = { 503: failure("Data unavailable or safe to spend off"), 401: failure("Sign-in required") };
registry.registerPath({
  method: "post", path: "/bank-link/webhook", operationId: "receiveBankWebhook",
  summary: "Receive a Plaid-signed bank update; no student session",
  request: { headers: z.object({ "plaid-verification": z.string() }), body: { content: { "application/json": { schema: z.object({
    webhook_type: z.string(), webhook_code: z.string(), item_id: z.string(), environment: z.enum(["sandbox", "production"]),
  }).passthrough() } } } },
  responses: { 200: { description: "Verified update received", content: { "application/json": { schema: z.object({ received: z.literal(true) }) } } },
    400: { description: "Invalid payload" }, 401: { description: "Invalid Plaid signature" }, 413: { description: "Body too large" }, 503: { description: "Updates unavailable" } },
});
registry.registerPath({
  method: "post", path: "/bank-link/link-token", operationId: "createBankLinkToken",
  summary: "Create a Plaid Link token: a new bank (the first or another), or update mode for one bank that needs a new sign-in",
  description: "No body, or no bankId: a new bank. With { bankId }: update mode for that bank, which must need a new sign-in (409 already_linked otherwise, 409 relink_needed when only linking again helps, 404 not_linked when it is not the student's). With PLAID_ENV production, only pilot students get one (403 pilot_only), and a new bank only while their allowance and the pilot's Item budget have room (503 bank_link_full). At most 10 banks (409 bank_limit).",
  security: [{ studentSession: [] }],
  request: { body: { required: false, ...body(bankChoiceSchema) } },
  responses: { 200: ok(registry.register("LinkToken", linkTokenSchema)), 400: failure("Invalid bank ID"), 403: failure("Not in the pilot"), 404: failure("That bank is not the student's"), 409: failure("Already linked, link again, or 10 banks already"), 502: failure("Plaid unreachable, or the pilot exchange failed (pilot_link_failed)"), ...safeToSpendResponses, 503: failure("Data unavailable, safe to spend off, or no room for a new bank") },
});
registry.registerPath({
  method: "post", path: "/bank-link", operationId: "createBankLink",
  summary: "Link a bank, the first or another: exchange Link's public token on the server and read the balances once",
  description: "A student may link several banks, each one Plaid Item, but never the same bank (Plaid institution) twice: 409 already_linked, before the exchange when institutionId (from Link's onSuccess metadata) names a bank already linked, after it when Plaid's own answer does (the new Item is removed at Plaid). A bank linked before Dec 4 has no institution id saved, so it is named with Plaid's /item/get first: while one cannot be named, every new bank is refused before the slot (502 bank_unavailable, try again; 409 relink_needed when its token cannot be opened or its Item is gone). A new Item Plaid cannot name while another bank is linked is removed at Plaid, and the answer is 502 bank_unavailable. At most 10 banks (409 bank_limit). With PLAID_ENV production, only pilot students may link (403 pilot_only), and each exchange first takes one slot of their allowance and of the pilot's Item budget, never given back (503 bank_link_full when none is left; the public token is not exchanged). A failed exchange after the slot was taken answers 502 pilot_link_failed, since trying again would only meet bank_link_full.",
  security: [{ studentSession: [] }],
  request: { body: body(createBankLinkSchema) },
  responses: { 201: ok(safeToSpendContract), 400: failure("Invalid or expired public token"), 403: failure("Not in the pilot"), 409: failure("That bank is already linked, 10 banks already, or an older bank must be linked again first"), 502: failure("Plaid unreachable or could not name a bank (try again), or the pilot exchange failed (pilot_link_failed)"), ...safeToSpendResponses, 503: failure("Data unavailable, safe to spend off, or no room for a new bank") },
});
registry.registerPath({
  method: "delete", path: "/bank-link", operationId: "deleteBankLink",
  summary: "Disconnect every bank: delete the tokens, balances, transactions and answers now; an Item Plaid did not remove is queued and removed at Plaid later",
  security: [{ studentSession: [] }],
  responses: { 204: { description: "Disconnected, even while Plaid is down" }, 404: failure("No bank linked"), 429: failure("An Item would be queued and 3 already wait for removal at Plaid; nothing changed"), 502: failure("Plaid unreachable on a database without disconnect_bank_link; nothing changed"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "delete", path: "/bank-link/banks/{bankId}", operationId: "deleteBank",
  summary: "Disconnect one bank: its token, balances, transactions and its accounts' choices now; the answers stay while another bank is linked",
  description: "As DELETE /bank-link, for one of the student's banks. The last bank takes the answers with it.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ bankId: z.uuid() }) },
  responses: { 204: { description: "Disconnected, even while Plaid is down" }, 400: failure("Invalid bank ID"), 404: failure("That bank is not the student's"), 429: failure("An Item would be queued and 3 already wait for removal at Plaid; nothing changed"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "post", path: "/bank-link/refresh", operationId: "refreshBankLink",
  summary: "Read the balances from Plaid again: every bank, or with { bankId } one",
  description: "Each bank's trouble is saved on that bank and the others are still read. 200 when at least one bank was read (a bank whose save failed then counts as unreachable); otherwise the trouble the student can act on first, whichever bank has it: 409 relink_needed, then 409 reconnect_needed, then 404 not_linked, then 503 data_unavailable, then 502 bank_unavailable.",
  security: [{ studentSession: [] }],
  request: { body: { required: false, ...body(bankChoiceSchema) } },
  responses: { 200: ok(safeToSpendContract), 400: failure("Invalid bank ID"), 404: failure("No bank linked"), 409: failure("Reconnect or link again"), 502: failure("Plaid unreachable"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "post", path: "/bank-link/findings", operationId: "readBankFindings",
  summary: "What the linked bank already shows: pay, family money and bills, filling the setup answers the first time, and last month's budget",
  security: [{ studentSession: [] }],
  responses: { 200: ok(bankFindingsSchema), 404: failure("No bank linked"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "get", path: "/safe-to-spend", operationId: "getSafeToSpend",
  summary: "Read safe to spend as last read: balances, answers and each step of the sum",
  security: [{ studentSession: [] }],
  responses: { 200: ok(safeToSpendContract), 404: failure("No bank linked"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "put", path: "/safe-to-spend/accounts", operationId: "saveAccountCounted",
  summary: "Count this account in safe to spend, or not: the student's choice for one account that is not a card",
  security: [{ studentSession: [] }],
  request: { body: body(accountCountedSchema) },
  responses: { 200: ok(safeToSpendContract), 400: failure("Invalid choice"), 404: failure("No such account, a card, or no bank linked"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "put", path: "/safe-to-spend/answers", operationId: "saveSafeToSpendAnswers",
  summary: "Save who covers each bill and the amount kept aside",
  security: [{ studentSession: [] }],
  request: { body: body(saveSafeToSpendAnswersSchema) },
  responses: { 200: ok(safeToSpendContract), 400: failure("Invalid answers"), 404: failure("No bank linked"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "put", path: "/safe-to-spend/income", operationId: "saveLeastIncome",
  summary: "Save the least the student is sure to make in a month, for income with no schedule",
  description: "Safe to spend v2.1 (Dec 7): counted as the month's income when no paycheck on a schedule is found. Never above the student's 3-month average, worked out on the server (409 above_average). 409 no_irregular_income when there is no income with no schedule to answer about; 503 income_answers_unavailable until 20261207130000_income_answers.sql is applied.",
  security: [{ studentSession: [] }],
  request: { body: body(saveLeastIncomeSchema) },
  responses: { 200: ok(safeToSpendContract), 400: failure("Invalid amount"), 404: failure("No bank linked"), 409: failure("Above the average, or nothing to answer about"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "put", path: "/safe-to-spend/paychecks", operationId: "savePaycheckAnswer",
  summary: "Answer the question about one payer: is this your paycheck, or how often a new job pays",
  description: "Safe to spend v2.1 (Dec 7): only the question asked now (income.paycheckQuestion) may be answered, with yes or no for confirm and a frequency for frequency (409 not_asked otherwise). Yes counts the payer's pay from its next payday; no never asks about the payer again and never counts it. 503 income_answers_unavailable until 20261207130000_income_answers.sql is applied.",
  security: [{ studentSession: [] }],
  request: { body: body(savePaycheckAnswerSchema) },
  responses: { 200: ok(safeToSpendContract), 400: failure("Invalid answer"), 404: failure("No bank linked"), 409: failure("Not the question asked now"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "delete", path: "/safe-to-spend/paychecks/{key}", operationId: "deletePaycheckAnswer",
  summary: "Undo an answer about one payer",
  description: "Safe to spend v2.1 (Dec 8): Profile, Paychecks you answered. The payer may be asked about and counted again. Answers the payers still answered, named from today's reading. 404 not_answered when the student has no answer about that payer; 503 income_answers_unavailable until 20261207130000_income_answers.sql is applied.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ key: payerKeySchema }) },
  responses: { 200: ok(answeredPaychecksSchema), 400: failure("Invalid payer key"), 404: failure("No such answer, or no bank linked"), ...safeToSpendResponses },
});

// The payments behind "Spent so far", and what the student says does not count.
const spendingContract = registry.register("Spending", spendingSchema);
const spendingResponses = { 200: ok(spendingContract), 400: failure("Invalid month, payment or amount"), 404: failure("No bank linked, or the payment is gone"), ...safeToSpendResponses };
registry.registerPath({
  method: "get", path: "/safe-to-spend/spending/{month}", operationId: "getSpending",
  summary: "Read the payments behind one month's spending, what was left out, and the deposits that could have paid something back",
  description: "Opened only when the student taps Spent so far (D44). For this month the list is the one safe to spend counts, so it adds up to it. A payment is named by a server-made key, never a transaction or account id.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ month: budgetMonthSchema }) },
  responses: spendingResponses,
});
registry.registerPath({
  method: "put", path: "/safe-to-spend/spending/{month}/{key}", operationId: "saveSpendingCorrection",
  summary: "Leave out part or all of one payment: an amount, or the deposits that paid it back",
  description: "Deposits must be ones the list offered; they stop counting as income. Answers the month's list and the new safe to spend. 503 corrections_unavailable until 20261223120000_transaction_corrections.sql is applied.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ month: budgetMonthSchema, key: spendingKeySchema }), body: body(saveCorrectionSchema) },
  responses: spendingResponses,
});
registry.registerPath({
  method: "delete", path: "/safe-to-spend/spending/{month}/{key}", operationId: "undoSpendingCorrection",
  summary: "Undo: count one payment in full again, and the deposits that paid it back",
  security: [{ studentSession: [] }],
  request: { params: z.object({ month: budgetMonthSchema, key: spendingKeySchema }) },
  responses: spendingResponses,
});

// Your money, This month (US-12): totals from the student's stored
// transactions and their typed numbers. Never a transaction or a merchant.
const budgetContract = registry.register("Budget", budgetSchema);
registry.registerPath({
  method: "get", path: "/budget", operationId: "getBudget",
  summary: "Read the last full month's budget: income, needs, wants, saving and what is left over or short",
  security: [{ studentSession: [] }],
  responses: { 200: ok(budgetContract), 404: failure("No bank linked"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "put", path: "/budget/lines/{line}", operationId: "saveBudgetLine",
  summary: "Save the student's own monthly number for one line, in place of the bank's",
  security: [{ studentSession: [] }],
  request: { params: z.object({ line: budgetLineKeySchema }), body: body(saveBudgetLineSchema) },
  responses: { 200: ok(budgetContract), 400: failure("Unknown line or invalid amount"), 404: failure("No bank linked"), ...safeToSpendResponses },
});
registry.registerPath({
  method: "delete", path: "/budget/lines/{line}", operationId: "deleteBudgetLine",
  summary: "Go back to the bank's number for one line: delete the student's own",
  security: [{ studentSession: [] }],
  request: { params: z.object({ line: budgetLineKeySchema }) },
  responses: { 200: ok(budgetContract), 400: failure("Unknown line"), 404: failure("No bank linked"), ...safeToSpendResponses },
});

registry.registerPath({
  method: "get", path: "/budget/lines/{line}/transactions/{month}", operationId: "getLineTransactions",
  summary: "Read the student's own posted transactions behind one line of the budget for one month",
  description: "Opened only when the student taps Income or a spending line (D44). The amounts add up to the line's bank number for that month: the same rules as the totals (plaid.is_income, plaid.is_spending). Date, name and amount only; never a transaction or account id.",
  security: [{ studentSession: [] }],
  request: { params: z.object({ line: budgetLineKeySchema, month: budgetMonthSchema }) },
  responses: { 200: ok(registry.register("LineTransactions", lineTransactionsSchema)), 400: failure("Unknown line or month"), 404: failure("No bank linked"), ...safeToSpendResponses },
});

// Left out on purpose: GET /cron/reminders (Vercel Cron) and
// /reminders/unsubscribe (the link in reminder emails). No client calls them;
// they are described in api/data-contract.md.

const generator = new OpenApiGeneratorV31(registry.definitions);
const document = generator.generateDocument({
  openapi: "3.1.0",
  info: { title: "CENSE API", version: "0.1.0", description: "Shared REST contract for the CENSE web and iOS clients.", license: { name: "Proprietary", identifier: "LicenseRef-CENSE-Proprietary" } },
  servers: [{ url: "/api/v1" }],
  security: [],
});
document.components = {
  ...document.components,
  securitySchemes: {
    studentSession: { type: "apiKey", in: "header", name: "Cookie", description: "Supabase Auth session cookie" },
  },
};

writeFileSync(resolve(import.meta.dirname, "../../api/openapi.yaml"), stringify(document));
