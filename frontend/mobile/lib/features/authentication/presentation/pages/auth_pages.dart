import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/network/api_client.dart' show rebaseToApi;
import '../../../billing/domain/billing.dart' show UrlOpener;
import '../../domain/auth.dart';
import '../bloc/auth_bloc.dart';
import '../bloc/auth_forms.dart';
import '../validators.dart';

class _AuthShell extends StatelessWidget {
  const _AuthShell({required this.title, this.subtitle, required this.children});
  final String title;
  final String? subtitle;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        gradient: LinearGradient(colors: [Theme.of(context).colorScheme.primary, Theme.of(context).colorScheme.secondary]),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(Icons.graphic_eq_rounded, color: Colors.black),
                    ),
                    const SizedBox(width: 10),
                    Text('SoundWave', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w900)),
                  ],
                ),
                const SizedBox(height: 28),
                Semantics(
                  header: true,
                  child: Text(title, style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
                ),
                if (subtitle != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(subtitle!, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
                  ),
                const SizedBox(height: 24),
                ...children,
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

class _ErrorBanner extends StatelessWidget {
  const _ErrorBanner(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.error.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: Theme.of(context).colorScheme.error.withValues(alpha: 0.5)),
      ),
      child: Text(text, style: TextStyle(color: Theme.of(context).colorScheme.error)),
    ),
  );
}

/* ---------------- Login ---------------- */
class LoginPage extends StatelessWidget {
  const LoginPage({super.key});
  @override
  Widget build(BuildContext context) => BlocProvider(
    create: (_) => LoginCubit(getIt<AuthRepository>(), onUser: (u) => getIt<AuthBloc>().add(AuthSignedIn(u))),
    child: const _LoginView(),
  );
}

class _LoginView extends StatefulWidget {
  const _LoginView();
  @override
  State<_LoginView> createState() => _LoginViewState();
}

class _LoginViewState extends State<_LoginView> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _obscure = true;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final identityOk = getIt<IdentityService>().available;
    return _AuthShell(
      title: 'Welcome back',
      subtitle: 'Sign in to keep listening.',
      children: [
        BlocBuilder<LoginCubit, AuthFormState>(
          builder: (context, s) => Form(
            key: _form,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (!identityOk) const _ErrorBanner("Sign-in isn't configured for this build (missing Firebase settings)."),
                TextFormField(
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  autofillHints: const [AutofillHints.email],
                  textInputAction: TextInputAction.next,
                  decoration: const InputDecoration(labelText: 'Email'),
                  validator: validateEmail,
                ),
                const SizedBox(height: 14),
                TextFormField(
                  controller: _password,
                  obscureText: _obscure,
                  autofillHints: const [AutofillHints.password],
                  textInputAction: TextInputAction.done,
                  decoration: InputDecoration(
                    labelText: 'Password',
                    suffixIcon: IconButton(
                      tooltip: _obscure ? 'Show password' : 'Hide password',
                      icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                      onPressed: () => setState(() => _obscure = !_obscure),
                    ),
                  ),
                  validator: (v) => (v == null || v.isEmpty) ? 'Enter your password' : null,
                  onFieldSubmitted: (_) => _submit(context),
                ),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(onPressed: () => context.push('/forgot'), child: const Text('Forgot password?')),
                ),
                if (s.error != null) _ErrorBanner(s.error!),
                if (s.errorCode == 'EMAIL_NOT_VERIFIED')
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Wrap(
                      spacing: 8,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(s.info ?? "Haven't received it?"),
                        if (s.info == null)
                          TextButton(onPressed: () => context.read<LoginCubit>().resend(_email.text), child: const Text('Resend verification email')),
                        TextButton(onPressed: () => context.push('/verify'), child: const Text("I've verified it")),
                      ],
                    ),
                  ),
                FilledButton(
                  onPressed: s.busy || !identityOk ? null : () => _submit(context),
                  child: s.busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Sign in'),
                ),
                const SizedBox(height: 12),
                OutlinedButton(onPressed: s.busy || !identityOk ? null : () => context.read<LoginCubit>().google(), child: const Text('Continue with Google')),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Text('New here?'),
                    TextButton(onPressed: () => context.push('/register'), child: const Text('Create an account')),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  void _submit(BuildContext context) {
    if (_form.currentState!.validate()) context.read<LoginCubit>().submit(_email.text, _password.text);
  }
}

/* ---------------- Register ---------------- */
class RegisterPage extends StatelessWidget {
  const RegisterPage({super.key});
  @override
  Widget build(BuildContext context) => BlocProvider(create: (_) => RegisterCubit(getIt<AuthRepository>()), child: const _RegisterView());
}

class _RegisterView extends StatefulWidget {
  const _RegisterView();
  @override
  State<_RegisterView> createState() => _RegisterViewState();
}

class _RegisterViewState extends State<_RegisterView> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _pw = TextEditingController();
  final _confirm = TextEditingController();

  @override
  void dispose() {
    for (final c in [_name, _email, _pw, _confirm]) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => BlocBuilder<RegisterCubit, AuthFormState>(
    builder: (context, s) {
      final cubit = context.read<RegisterCubit>();
      if (s.status == FormStatus.success) {
        return _AuthShell(
          title: 'Check your email',
          subtitle: cubit.verificationEmailSent
              ? 'We sent a verification link to ${cubit.registeredEmail}.'
              : "Your account is created, but we couldn't send the email to ${cubit.registeredEmail} right now.",
          children: [
            if (cubit.demoInboxUrl != null) ...[
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  border: Border.all(color: Theme.of(context).colorScheme.primary, width: 2),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Text('Demo mode: no real email is sent. Open the demo inbox to read it.', style: TextStyle(fontWeight: FontWeight.w600)),
              ),
              TextButton(
                // The server may know itself as "localhost"; aim the link at the API address this app is configured with.
                onPressed: () => getIt<UrlOpener>().open(rebaseToApi(Uri.parse(cubit.demoInboxUrl!))),
                child: const Text('Open the demo inbox'),
              ),
            ],
            const Text('Open the link, then come back and sign in.'),
            const SizedBox(height: 16),
            OutlinedButton(
              onPressed: () => getIt<AuthRepository>()
                  .resendVerification(cubit.registeredEmail!)
                  .then((_) {
                    if (context.mounted) showToast(context, 'Sent again');
                  })
                  .catchError((Object _) {
                    if (context.mounted) showToast(context, "Couldn't resend. Try again.", error: true);
                  }),
              child: const Text('Resend email'),
            ),
            TextButton(onPressed: () => context.go('/login'), child: const Text('Go to sign in')),
          ],
        );
      }
      return _AuthShell(
        title: 'Create your account',
        subtitle: 'Free forever. Upgrade any time.',
        children: [
          Form(
            key: _form,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextFormField(
                  controller: _name,
                  textCapitalization: TextCapitalization.words,
                  autofillHints: const [AutofillHints.name],
                  decoration: const InputDecoration(labelText: 'Display name'),
                  validator: validateName,
                ),
                const SizedBox(height: 14),
                TextFormField(
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  autofillHints: const [AutofillHints.email],
                  decoration: const InputDecoration(labelText: 'Email'),
                  validator: validateEmail,
                ),
                const SizedBox(height: 14),
                TextFormField(
                  controller: _pw,
                  obscureText: true,
                  autofillHints: const [AutofillHints.newPassword],
                  decoration: const InputDecoration(labelText: 'Password', helperText: '8+ characters with upper, lower case and a digit'),
                  validator: validatePassword,
                ),
                const SizedBox(height: 14),
                TextFormField(
                  controller: _confirm,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: 'Confirm password'),
                  validator: (v) => v == _pw.text ? null : 'Passwords do not match',
                ),
                const SizedBox(height: 16),
                if (s.error != null) _ErrorBanner(s.error!),
                FilledButton(
                  onPressed: s.busy
                      ? null
                      : () {
                          if (_form.currentState!.validate()) cubit.submit(name: _name.text, email: _email.text, password: _pw.text);
                        },
                  child: s.busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Create account'),
                ),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Text('Already have an account?'),
                    TextButton(onPressed: () => context.go('/login'), child: const Text('Sign in')),
                  ],
                ),
              ],
            ),
          ),
        ],
      );
    },
  );
}

/* ---------------- Forgot password ---------------- */
class ForgotPasswordPage extends StatelessWidget {
  const ForgotPasswordPage({super.key});
  @override
  Widget build(BuildContext context) => BlocProvider(create: (_) => ForgotPasswordCubit(getIt<AuthRepository>()), child: const _ForgotView());
}

class _ForgotView extends StatefulWidget {
  const _ForgotView();
  @override
  State<_ForgotView> createState() => _ForgotViewState();
}

class _ForgotViewState extends State<_ForgotView> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => BlocBuilder<ForgotPasswordCubit, AuthFormState>(
    builder: (context, s) => _AuthShell(
      title: 'Reset your password',
      subtitle: "We'll email you a link if the account exists.",
      children: [
        if (s.status == FormStatus.success)
          const Text('If that email has an account, a reset link is on its way.')
        else
          Form(
            key: _form,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextFormField(
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Email'),
                  validator: validateEmail,
                ),
                const SizedBox(height: 16),
                if (s.error != null) _ErrorBanner(s.error!),
                FilledButton(
                  onPressed: s.busy
                      ? null
                      : () {
                          if (_form.currentState!.validate()) context.read<ForgotPasswordCubit>().submit(_email.text);
                        },
                  child: s.busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Send reset link'),
                ),
              ],
            ),
          ),
        TextButton(onPressed: () => context.go('/login'), child: const Text('Back to sign in')),
      ],
    ),
  );
}

/* ---------------- Verify email ---------------- */
class VerifyEmailPage extends StatefulWidget {
  const VerifyEmailPage({super.key});
  @override
  State<VerifyEmailPage> createState() => _VerifyEmailPageState();
}

class _VerifyEmailPageState extends State<VerifyEmailPage> {
  String? _message;
  bool _busy = false;

  Future<void> _check() async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      final u = await getIt<AuthRepository>().confirmVerification();
      if (!mounted) return;
      if (u == null) {
        setState(() => _message = 'Sign in first, then we can confirm your email.');
      } else {
        context.go('/login');
      }
    } catch (e) {
      final code = e.toString();
      setState(
        () => _message = code.contains('EMAIL_NOT_VERIFIED')
            ? "We can't see the verification yet. Open the link in your email first."
            : "Couldn't check right now. Try again.",
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => _AuthShell(
    title: 'Verify your email',
    subtitle: 'Click the link we emailed you, then confirm below.',
    children: [
      if (_message != null) _ErrorBanner(_message!),
      FilledButton(onPressed: _busy ? null : _check, child: const Text("I've verified my email")),
      TextButton(onPressed: () => context.go('/login'), child: const Text('Back to sign in')),
    ],
  );
}
