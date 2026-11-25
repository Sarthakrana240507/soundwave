import 'package:flutter_test/flutter_test.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:soundwave_mobile/features/authentication/data/identity_services.dart';

void main() {
  test(
    'every Google sign-in failure maps to a specific, actionable message (no silent generic fallback)',
    () {
      final messages = {
        for (final c in GoogleSignInExceptionCode.values)
          c: googleSignInMessage(c),
      };
      expect(
        messages[GoogleSignInExceptionCode.canceled],
        'Sign-in was cancelled.',
      );
      expect(
        messages[GoogleSignInExceptionCode.unknownError],
        contains('Google account is added on this device'),
      );
      expect(
        messages[GoogleSignInExceptionCode.clientConfigurationError],
        contains('not set up correctly'),
      );
      expect(
        messages.values.toSet().length,
        greaterThan(4),
      ); // distinct reasons, not one catch-all
      expect(
        messages.values.every((m) => m.isNotEmpty && !m.contains('failed.')),
        isTrue,
      );
    },
  );
}
