// Create (or reuse) a user and print the SQL that makes them a platform admin.
//   node --env-file=.env.local scripts/create-admin.mjs you@example.com 'a-strong-password'
// Granting admin is deliberately NOT possible through the API: run the printed SQL
// in the Supabase SQL editor (or psql) yourself.
import { createClient } from "@supabase/supabase-js";

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error("usage: node --env-file=.env.local scripts/create-admin.mjs <email> <password>");
  process.exit(1);
}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const { error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
if (error && !/already/i.test(error.message)) {
  console.error("Could not create user:", error.message);
  process.exit(1);
}
console.log(error ? `User ${email} already exists.` : `Created ${email}.`);
console.log(`Now run this SQL as the database owner:\n  select public.grant_platform_admin('${email.replace(/'/g, "''")}');`);
