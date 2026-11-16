import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/authentication/domain/auth.dart';
import 'package:soundwave_mobile/features/authentication/presentation/bloc/auth_bloc.dart';
import 'package:soundwave_mobile/features/music/domain/entities.dart';
import 'package:soundwave_mobile/features/notifications/domain/notifications.dart';
import 'package:soundwave_mobile/features/notifications/presentation/bloc/notifications_cubit.dart';
import 'package:soundwave_mobile/features/notifications/presentation/pages/notifications_page.dart';
import 'package:soundwave_mobile/features/settings/domain/account.dart';
import 'package:soundwave_mobile/features/settings/presentation/bloc/settings_cubit.dart';
import 'package:soundwave_mobile/features/settings/presentation/pages/settings_page.dart';
import 'package:soundwave_mobile/features/social/domain/social.dart';
import 'package:soundwave_mobile/features/social/presentation/bloc/social_cubits.dart';
import 'package:soundwave_mobile/features/social/presentation/pages/friends_page.dart';
import 'package:soundwave_mobile/features/social/presentation/pages/profile_page.dart';
import 'package:soundwave_mobile/theme/app_theme.dart';

import '../../helpers.dart';

class MockSocial extends Mock implements SocialRepository {}
class MockAccount extends Mock implements AccountRepository {}
class MockAuthRepo extends Mock implements AuthRepository {}

final getIt = GetIt.instance;
const ana = PublicUser(id: '507f1f77bcf86cd799439011', displayName: 'Ana', username: 'ana', followerCount: 3);
const meUser = AppUser(id: 'u1', email: 'me@x.co', emailVerified: true, displayName: 'Me Myself', role: 'user', plan: 'free', username: 'me');

ActivityItem act(String id, String type, String target, {String targetType = 'album', String tid = '507f1f77bcf86cd799439022'}) => ActivityItem(
      id: id, type: type, at: DateTime.now().subtract(const Duration(minutes: 5)), user: ana, target: ActivityTarget(type: targetType, id: tid, title: target, subtitle: 'Aurora'));

Future<void> pumpPage(WidgetTester t, Widget page, {List<BlocProvider> providers = const []}) async {
  t.view.physicalSize = const Size(800, 2200);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(MultiBlocProvider(
    providers: [BlocProvider<PlayerCubitStub>(create: (_) => PlayerCubitStub()), ...providers],
    child: MaterialApp.router(
      theme: AppTheme.dark(),
      routerConfig: GoRouter(routes: [
        GoRoute(path: '/', builder: (_, _) => page),
        GoRoute(path: '/user/:id', builder: (_, s) => Scaffold(body: Text('profile ${s.pathParameters['id']}'))),
        GoRoute(path: '/album/:id', builder: (_, s) => Scaffold(body: Text('album ${s.pathParameters['id']}'))),
        GoRoute(path: '/playlist/:id', builder: (_, s) => Scaffold(body: Text('playlist ${s.pathParameters['id']}'))),
        GoRoute(path: '/room/:code', builder: (_, s) => Scaffold(body: Text('room ${s.pathParameters['code']}'))),
        GoRoute(path: '/settings', builder: (_, _) => const Scaffold(body: Text('settings page'))),
        GoRoute(path: '/premium', builder: (_, _) => const Scaffold(body: Text('premium page'))),
      ]),
    ),
  ));
  await t.pump();
  await t.pump(const Duration(milliseconds: 50));
}

/// Placeholder so MultiBlocProvider always has a non-empty list; pages under test don't use it.
class PlayerCubitStub extends Cubit<int> {
  PlayerCubitStub() : super(0);
}

void main() {
  late MockSocial social;
  setUp(() {
    social = MockSocial();
    getIt.registerSingleton<SocialRepository>(social);
  });
  tearDown(() => getIt.reset());

  group('FriendsView', () {
    testWidgets('shows what friends are doing, in words, and opens the album they played', (t) async {
      when(() => social.feed()).thenAnswer((_) async => Paged([act('a1', 'liked', 'Blue Hour'), act('a2', 'followed', 'Bo', targetType: 'user')], null));
      await pumpPage(t, const FriendsView(), providers: [BlocProvider<FeedCubit>(create: (_) => FeedCubit(social)..load())]);
      expect(find.textContaining('liked Blue Hour'), findsOneWidget);
      expect(find.textContaining('started following Bo'), findsOneWidget);
      await t.tap(find.textContaining('liked Blue Hour'));
      await t.pumpAndSettle();
      expect(find.text('album 507f1f77bcf86cd799439022'), findsOneWidget);
    });

    testWidgets('an empty feed explains how to fill it', (t) async {
      when(() => social.feed()).thenAnswer((_) async => const Paged([], null));
      await pumpPage(t, const FriendsView(), providers: [BlocProvider<FeedCubit>(create: (_) => FeedCubit(social)..load())]);
      expect(find.text('Nothing here yet'), findsOneWidget);
    });

    testWidgets('typing searches people (after a pause) and results open their profile', (t) async {
      when(() => social.feed()).thenAnswer((_) async => const Paged([], null));
      when(() => social.searchUsers('an')).thenAnswer((_) async => const [ana]);
      await pumpPage(t, const FriendsView(), providers: [BlocProvider<FeedCubit>(create: (_) => FeedCubit(social)..load())]);
      await t.enterText(find.byType(TextField), 'a');
      await t.pump(const Duration(milliseconds: 400));
      verifyNever(() => social.searchUsers(any()));
      await t.enterText(find.byType(TextField), 'an');
      await t.pump(const Duration(milliseconds: 400));
      await t.pump();
      expect(find.text('Ana'), findsOneWidget);
      expect(find.textContaining('@ana'), findsOneWidget);
      await t.tap(find.text('Ana'));
      await t.pumpAndSettle();
      expect(find.text('profile 507f1f77bcf86cd799439011'), findsOneWidget);
    });

    testWidgets('no matches says so', (t) async {
      when(() => social.feed()).thenAnswer((_) async => const Paged([], null));
      when(() => social.searchUsers(any())).thenAnswer((_) async => const []);
      await pumpPage(t, const FriendsView(), providers: [BlocProvider<FeedCubit>(create: (_) => FeedCubit(social)..load())]);
      await t.enterText(find.byType(TextField), 'zzzz');
      await t.pump(const Duration(milliseconds: 400));
      await t.pump();
      expect(find.text('No people found'), findsOneWidget);
    });
  });

  group('ProfileView', () {
    Future<void> open(WidgetTester t, Profile p, {List<ActivityItem> activity = const []}) async {
      when(() => social.profile(any())).thenAnswer((_) async => p);
      when(() => social.publicPlaylists(any())).thenAnswer((_) async => const []);
      when(() => social.activity(any(), limit: any(named: 'limit'))).thenAnswer((_) async => Paged(activity, null));
      await pumpPage(t, const ProfileView(), providers: [BlocProvider<ProfileCubit>(create: (_) => ProfileCubit(social, ana.id)..load())]);
    }

    testWidgets('another user: counts, bio, Follow button, and their activity without repeating their name', (t) async {
      await open(t, const Profile(user: ana, isSelf: false, isFollowing: false, locked: false, bio: 'Synth fan', followerCount: 12, followingCount: 4), activity: [act('a1', 'played', 'Blue Hour')]);
      expect(find.text('Synth fan'), findsOneWidget);
      expect(find.text('12 followers · 4 following'), findsOneWidget);
      expect(find.text('Follow'), findsOneWidget);
      expect(find.textContaining('listened to Blue Hour'), findsOneWidget);
    });

    testWidgets('tapping Follow flips to Following right away', (t) async {
      when(() => social.setFollowed(any(), any())).thenAnswer((_) async => true);
      await open(t, const Profile(user: ana, isSelf: false, isFollowing: false, locked: false));
      await t.tap(find.text('Follow'));
      await t.pump();
      expect(find.text('Following'), findsOneWidget);
    });

    testWidgets('your own profile offers Edit instead of Follow', (t) async {
      await open(t, const Profile(user: ana, isSelf: true, isFollowing: false, locked: false));
      expect(find.text('Edit profile'), findsOneWidget);
      expect(find.text('Follow'), findsNothing);
    });

    testWidgets('a private profile shows only the header and a lock, with a way to follow', (t) async {
      await open(t, const Profile(user: ana, isSelf: false, isFollowing: false, locked: true, bio: 'secret bio'));
      expect(find.text('This profile is private'), findsOneWidget);
      expect(find.text('secret bio'), findsNothing, reason: 'locked profiles must not leak their bio');
      expect(find.textContaining('followers'), findsNothing);
      expect(find.text('Follow to see more'), findsOneWidget);
    });
  });

  group('NotificationsPage', () {
    late MockNotificationRepo repo;
    NotificationItem n(String id, String type, String title, {bool read = false, Map<String, String> data = const {}}) => NotificationItem(id: id, type: type, title: title, read: read, createdAt: DateTime.now().subtract(const Duration(hours: 2)), data: data);

    Future<NotificationsCubit> open(WidgetTester t, List<NotificationItem> items, int unread) async {
      repo = MockNotificationRepo(); // created here, before stubbing, so every test stubs its own mock
      when(() => repo.list()).thenAnswer((_) async => Paged(items, null));
      when(() => repo.unreadCount()).thenAnswer((_) async => unread);
      when(() => repo.markRead(any())).thenAnswer((_) async {});
      when(() => repo.markAllRead()).thenAnswer((_) async {});
      final c = NotificationsCubit(repo);
      await pumpPage(t, const NotificationsPage(), providers: [BlocProvider<NotificationsCubit>.value(value: c)]);
      return c;
    }

    testWidgets('lists notifications, unread ones marked', (t) async {
      await open(t, [n('1', 'follower', 'Ana followed you'), n('2', 'system', 'Welcome', read: true)], 1);
      expect(find.text('Ana followed you'), findsOneWidget);
      expect(find.byWidgetPredicate((w) => w is Semantics && w.properties.label == 'Unread'), findsOneWidget);
    });

    testWidgets('tapping marks it read and opens what it is about', (t) async {
      final c = await open(t, [n('1', 'follower', 'Ana followed you', data: {'userId': '507f1f77bcf86cd799439011'})], 1);
      await t.tap(find.text('Ana followed you'));
      await t.pumpAndSettle();
      expect(c.state.unread, 0);
      verify(() => repo.markRead('1')).called(1);
      expect(find.text('profile 507f1f77bcf86cd799439011'), findsOneWidget);
    });

    testWidgets('a room invite opens the room', (t) async {
      await open(t, [n('1', 'collaboration', 'Hana invited you', data: {'roomCode': 'ABC234'})], 1);
      await t.tap(find.text('Hana invited you'));
      await t.pumpAndSettle();
      expect(find.text('room ABC234'), findsOneWidget);
    });

    testWidgets('Mark all read zeroes everything', (t) async {
      final c = await open(t, [n('1', 'system', 'A'), n('2', 'system', 'B')], 2);
      await t.tap(find.text('Mark all read'));
      await t.pump();
      expect(c.state.unread, 0);
      verify(() => repo.markAllRead()).called(1);
    });

    testWidgets('empty inbox', (t) async {
      await open(t, const [], 0);
      expect(find.text("You're all caught up"), findsOneWidget);
    });
  });

  group('SettingsView', () {
    late MockAccount account;
    late MockAuthRepo authRepo;
    late AuthBloc auth;

    setUp(() {
      account = MockAccount();
      authRepo = MockAuthRepo();
      auth = AuthBloc(authRepo);
    });

    Future<SettingsCubit> open(WidgetTester t, {AppUser user = meUser, PushService push = const NoPushService('Push notifications need a Firebase project, which this build was not configured with.')}) async {
      getIt.registerSingleton<PushService>(push);
      final c = SettingsCubit(account, user, onUserChanged: (u) => auth.add(AuthUserUpdated(u)));
      await pumpPage(t, const SettingsView(), providers: [BlocProvider<SettingsCubit>.value(value: c), BlocProvider<AuthBloc>.value(value: auth)]);
      return c;
    }

    testWidgets('shows who you are and your plan, and links to Premium for free users', (t) async {
      await open(t);
      expect(find.text('Me Myself'), findsOneWidget);
      expect(find.text('Free plan'), findsOneWidget);
      await t.tap(find.text('Free plan'));
      await t.pumpAndSettle();
      expect(find.text('premium page'), findsOneWidget);
    });

    testWidgets('flipping a privacy switch calls the server with exactly that change', (t) async {
      when(() => account.updateProfile(privateProfile: true)).thenAnswer((_) async => const AppUser(id: 'u1', email: 'me@x.co', emailVerified: true, displayName: 'Me Myself', role: 'user', plan: 'free', privateProfile: true));
      final c = await open(t);
      await t.tap(find.text('Private profile'));
      await t.pump();
      await t.pump();
      expect(c.state.user.privateProfile, isTrue);
      verify(() => account.updateProfile(privateProfile: true)).called(1);
      expect(auth.state.user?.privateProfile, isTrue, reason: 'the rest of the app sees the change');
    });

    testWidgets('a failed toggle snaps back and tells the user', (t) async {
      when(() => account.updateProfile(hideListeningActivity: true)).thenThrow(const AppException('NETWORK', "Can't reach the server."));
      final c = await open(t);
      await t.tap(find.text('Hide my listening activity'));
      await t.pump();
      await t.pump(const Duration(milliseconds: 50));
      expect(c.state.user.hideListeningActivity, isFalse);
      expect(find.text("Can't reach the server."), findsOneWidget);
    });

    testWidgets('device push is honestly disabled when this build has no Firebase project', (t) async {
      await open(t);
      expect(find.textContaining('need a Firebase project'), findsOneWidget);
      final tile = t.widget<SwitchListTile>(find.widgetWithText(SwitchListTile, 'Notifications on this device'));
      expect(tile.onChanged, isNull);
    });

    testWidgets('edit profile: a validation problem stays in the dialog; a taken username shows the server message', (t) async {
      await open(t);
      await t.tap(find.text('Edit'));
      await t.pumpAndSettle();
      await t.enterText(find.widgetWithText(TextField, 'Name'), '');
      await t.tap(find.text('Save'));
      await t.pumpAndSettle();
      expect(find.text('Enter a name.'), findsOneWidget);
      verifyNever(() => account.updateProfile(displayName: any(named: 'displayName'), username: any(named: 'username'), bio: any(named: 'bio')));

      await t.enterText(find.widgetWithText(TextField, 'Name'), 'Me Myself');
      await t.enterText(find.widgetWithText(TextField, 'Username'), 'taken');
      when(() => account.updateProfile(displayName: any(named: 'displayName'), username: 'taken', bio: any(named: 'bio'))).thenThrow(const AppException('USERNAME_TAKEN', 'That username is already taken', status: 409));
      await t.tap(find.text('Save'));
      await t.pumpAndSettle();
      expect(find.text('That username is already taken'), findsOneWidget);
      expect(find.text('Edit profile'), findsOneWidget, reason: 'dialog stays open so they can fix it');
    });

    testWidgets('deleting the account asks first, and Cancel does nothing', (t) async {
      await open(t);
      await t.scrollUntilVisible(find.text('Delete account'), 300, scrollable: find.byType(Scrollable).first);
      await t.tap(find.text('Delete account'));
      await t.pumpAndSettle();
      expect(find.text('Delete your account?'), findsOneWidget);
      await t.tap(find.text('Cancel'));
      await t.pumpAndSettle();
      verifyNever(() => account.deleteAccount());
    });
  });
}
