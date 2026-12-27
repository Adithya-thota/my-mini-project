
export function validateFirebaseClaims(claims, projectId, now = Date.now()) {
  const uid = claims?.uid || claims?.sub;

  const valid = Boolean(claims)
    && typeof uid === 'string'
    && uid.length > 0
    && claims.aud === projectId
    && claims.iss === `https://securetoken.google.com/${projectId}`
    && Number(claims.exp) * 1000 > now;

  if (!valid) {
    throw new Error('A current, valid Firebase token is required.');
  }

  return uid;
}
