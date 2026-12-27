function withSupabaseRole(customClaims = {}) {
  const claims = { ...customClaims };
  if (claims.role && claims.role !== 'authenticated') {
    throw new Error('Conflicting Firebase custom claim named role.');
  }
  return { ...claims, role: 'authenticated' };
}

async function assignSupabaseRole(auth, uid) {
  const user = await auth.getUser(uid);
  const nextClaims = withSupabaseRole(user.customClaims || {});
  if (user.customClaims?.role === 'authenticated') return false;
  await auth.setCustomUserClaims(uid, nextClaims);
  return true;
}

async function syncSupabaseRoles(auth, users) {
  let updated = 0;
  let unchanged = 0;
  const failures = [];
  for (const user of users) {
    if (user.customClaims?.role === 'authenticated') {
      unchanged += 1;
      continue;
    }
    try {
      await auth.setCustomUserClaims(user.uid, withSupabaseRole(user.customClaims || {}));
      updated += 1;
    } catch (error) {
      failures.push({ code: error?.code || 'unknown' });
    }
  }
  return { updated, unchanged, failures };
}

module.exports = { withSupabaseRole, assignSupabaseRole, syncSupabaseRoles };
