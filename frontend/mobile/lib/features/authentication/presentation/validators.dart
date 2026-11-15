final _email = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');

String? validateEmail(String? v) => (v == null || !_email.hasMatch(v.trim())) ? 'Enter a valid email' : null;

/// Mirrors the server policy (8+ chars, upper, lower, digit) so users get instant feedback; the server still enforces it.
String? validatePassword(String? v) {
  final p = v ?? '';
  if (p.length < 8) return 'At least 8 characters';
  if (!RegExp(r'[a-z]').hasMatch(p)) return 'Add a lowercase letter';
  if (!RegExp(r'[A-Z]').hasMatch(p)) return 'Add an uppercase letter';
  if (!RegExp(r'\d').hasMatch(p)) return 'Add a digit';
  return null;
}

String? validateName(String? v) => (v == null || v.trim().isEmpty) ? 'Enter a name' : (v.trim().length > 60 ? 'Keep it under 60 characters' : null);
