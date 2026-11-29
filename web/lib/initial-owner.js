// Call only with an identity returned by verifyGoogleIdToken.
export async function seedInitialOwner(db, configuredEmail, identity, now) {
  const email = configuredEmail?.trim().toLowerCase();
  if (!email || identity.email !== email || !identity.sub) return;

  await db.prepare(`
    INSERT INTO members (email, role, google_sub, created)
    SELECT ?, 'owner', ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM members)
  `).bind(email, identity.sub, now).run();
}
