import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../../player/domain/playback.dart';
import '../../domain/room_sync.dart';
import '../../domain/rooms.dart';

enum RoomPhase { joining, live, reconnecting, closed, failed }

class RoomState extends Equatable {
  const RoomState({this.phase = RoomPhase.joining, this.snapshot, this.errorCode, this.errorMessage, this.notice, this.noticeId = 0});
  final RoomPhase phase;
  final RoomSnapshot? snapshot;
  final String? errorCode;
  final String? errorMessage;
  final String? notice;
  final int noticeId;

  RoomState copyWith({RoomPhase? phase, RoomSnapshot? snapshot, String? errorCode, String? errorMessage, bool clearError = false}) => RoomState(
        phase: phase ?? this.phase, snapshot: snapshot ?? this.snapshot, errorCode: clearError ? null : (errorCode ?? this.errorCode),
        errorMessage: clearError ? null : (errorMessage ?? this.errorMessage), notice: notice, noticeId: noticeId,
      );

  RoomState withNotice(String text) => RoomState(phase: phase, snapshot: snapshot, errorCode: errorCode, errorMessage: errorMessage, notice: text, noticeId: noticeId + 1);

  @override
  List<Object?> get props => [phase, snapshot, errorCode, errorMessage, noticeId];
}

/// One listening-room session. While it exists it owns the audio engine: the server's playback state is the truth,
/// and this keeps the local player matching it (load, seek, play/pause, drift correction) across reconnects.
class RoomCubit extends Cubit<RoomState> {
  RoomCubit({
    required this.gateway, required this.playback, required this.code, required this.meId,
    int Function()? nowMs, Duration? tickEvery = const Duration(seconds: 1),
  })  : _now = nowMs ?? (() => DateTime.now().millisecondsSinceEpoch),
        _tickEvery = tickEvery,
        super(const RoomState());

  final RoomGateway gateway;
  final PlaybackController playback;
  final String code;
  final String meId;
  final int Function() _now;
  final Duration? _tickEvery;

  int _offset = 0; // server clock minus local clock
  int _revision = -1;
  bool _joining = false;
  bool _left = false;
  bool _everLive = false;
  Future<void> _applyChain = Future.value();
  final _subs = <StreamSubscription<Object?>>[];
  Timer? _timer;

  bool get isHost => state.snapshot?.hostId == meId;
  int get serverNow => _now() + _offset;

  Future<void> start() async {
    _subs
      ..add(gateway.states.listen((s) {
        if (s.code == code) _enqueueApply(s);
      }))
      ..add(gateway.participants.listen((p) {
        final s = state.snapshot;
        if (s != null) emit(state.copyWith(snapshot: s.withParticipants(p)));
      }))
      ..add(gateway.closed.listen((c) {
        if (c == code) _onClosed();
      }))
      ..add(gateway.connection.listen((up) {
        if (up) {
          unawaited(_join());
        } else if (_everLive && !_left) {
          emit(state.copyWith(phase: RoomPhase.reconnecting));
        }
      }));
    final t = _tickEvery;
    if (t != null) _timer = Timer.periodic(t, (_) => unawaited(tick()));
    if (gateway.isConnected) {
      await _join();
    } else {
      gateway.connect();
    }
  }

  /// (Re)join: measure the clock, ask for the full state, apply it. Also the resync path after a reconnect.
  Future<void> _join() async {
    if (_joining || _left) return;
    _joining = true;
    try {
      _offset = await estimateClockOffset(gateway.serverTime, nowMs: _now);
      final snap = await gateway.join(code);
      if (_left) return;
      _revision = -1; // a fresh join is authoritative even if its revision is lower than something we saw before
      _everLive = true;
      emit(state.copyWith(phase: RoomPhase.live, clearError: true));
      await _enqueueApply(snap);
    } catch (e) {
      final err = AppException.from(e);
      if (!_left) emit(state.copyWith(phase: RoomPhase.failed, errorCode: err.code, errorMessage: err.message));
    } finally {
      _joining = false;
    }
  }

  Future<void> _enqueueApply(RoomSnapshot s) => _applyChain = _applyChain.then((_) => _apply(s)).catchError((_) {});

  Future<void> _apply(RoomSnapshot s) async {
    if (_left) return;
    if (s.playback.revision < _revision) return; // an older broadcast arriving late
    _revision = s.playback.revision;
    emit(state.copyWith(snapshot: s, phase: state.phase == RoomPhase.reconnecting ? RoomPhase.live : null));
    await _execute(planSync(server: s.playback, serverNowMs: serverNow, local: _local()));
  }

  LocalPlayer _local() {
    final p = playback.snapshot;
    return LocalPlayer(songId: p.current?.id, positionMs: p.position.inMilliseconds, playing: p.playing);
  }

  Future<void> _execute(SyncPlan plan) async {
    if (plan.isNoop) return;
    if (plan.stop) return playback.stopAndClear();
    final load = plan.loadSong;
    if (load != null) {
      await playback.playQueue([load.toSong()], source: 'room', resumeAt: Duration(milliseconds: plan.seekToMs ?? 0));
    } else if (plan.seekToMs != null) {
      await playback.seek(Duration(milliseconds: plan.seekToMs!));
    }
    final want = plan.setPlaying;
    if (want != null && playback.snapshot.playing != want) await playback.togglePlay();
  }

  /// Periodic drift correction. Only nudges when clearly off, so in-sync listeners hear nothing.
  Future<void> tick() async {
    final s = state.snapshot;
    if (s == null || _left || state.phase != RoomPhase.live) return;
    final plan = planDriftCorrection(server: s.playback, serverNowMs: serverNow, local: _local());
    if (!plan.isNoop) await _execute(plan);
  }

  // ------------------------------------------------------------ actions

  Future<void> _try(Future<void> Function() f) async {
    try {
      await f();
    } catch (e) {
      if (!isClosed) emit(state.withNotice(AppException.from(e).message));
    }
  }

  /// Host-only (the server enforces this too).
  Future<void> control(RoomControl c) => _try(() async {
        if (!isHost) throw const AppException('FORBIDDEN', 'Only the host can control playback.');
        await gateway.control(code, c);
      });

  Future<void> addSong(String songId) => _try(() => gateway.queueAdd(code, songId));
  Future<void> removeFromQueue(int index) => _try(() => gateway.queueRemove(code, index));
  Future<void> closeRoom() => _try(() => gateway.close(code));

  void _onClosed() {
    if (_left) return;
    emit(state.copyWith(phase: RoomPhase.closed));
    unawaited(playback.stopAndClear());
  }

  /// Leave the room and stop its audio. Safe to call more than once.
  Future<void> leave() async {
    if (_left) return;
    _left = true;
    _timer?.cancel();
    try {
      await gateway.leave(code);
    } catch (_) {/* the server marks us offline when the socket drops anyway */}
    if (state.phase != RoomPhase.failed && state.phase != RoomPhase.closed) await playback.stopAndClear();
  }

  @override
  Future<void> close() async {
    await leave();
    for (final s in _subs) {
      await s.cancel();
    }
    return super.close();
  }
}
