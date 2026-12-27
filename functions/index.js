const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
const { assignSupabaseRole } = require('./claimHelpers');

if (!admin.apps.length) admin.initializeApp();

exports.assignSupabaseAuthenticatedRole = functions
  .runWith({ failurePolicy: true })
  .auth.user()
  .onCreate(async user => {
    try {
      const changed = await assignSupabaseRole(admin.auth(), user.uid);
      if (changed) console.info('[AssignTrack] Supabase role claim assigned for a new account.');
    } catch (error) {
      console.error('[AssignTrack] New account role claim assignment failed.', {
        code: error?.code || 'unknown',
      });
      throw error;
    }
  });
