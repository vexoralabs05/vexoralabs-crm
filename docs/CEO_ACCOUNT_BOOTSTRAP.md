# CEO account bootstrap

The CRM intentionally has no public registration route and the `profiles` table has no client-side insert/update policy.

1. Open the dedicated Supabase project.
2. Go to Authentication → Users → Add user.
3. Create Shenol and Thenul using their real email addresses and strong unique passwords. Enable email confirmation only if the email delivery configuration is ready.
4. In SQL Editor, insert the profile rows using the two actual emails. The exact SQL is in the repository README.
5. Both users sign in through the CRM email/password form.

Do not commit passwords, service-role keys, secret API keys or Auth export files. The usernames/passwords previously shared in chat are not suitable for reuse as production credentials.
