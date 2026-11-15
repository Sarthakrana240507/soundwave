import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/utils/format.dart';
import 'package:soundwave_mobile/features/home/presentation/pages/home_page.dart';

void main() {
  test('fmtTime is defensive', () {
    expect(fmtTime(65), '1:05');
    expect(fmtTime(0), '0:00');
    expect(fmtTime(double.nan), '0:00');
    expect(fmtTime(-3), '0:00');
    expect(fmtTime(3599), '59:59');
  });
  test('counts and durations', () {
    expect(fmtCount(999), '999');
    expect(fmtCount(1500), '1.5K');
    expect(fmtCount(25000), '25K');
    expect(fmtCount(2500000), '2.5M');
    expect(fmtDuration(45 * 60), '45 min');
    expect(fmtDuration(95 * 60), '1 hr 35 min');
  });
  test('relative time', () {
    final now = DateTime(2026, 11, 15, 12);
    expect(timeAgo(now.subtract(const Duration(seconds: 5)), now: now), 'just now');
    expect(timeAgo(now.subtract(const Duration(minutes: 7)), now: now), '7m ago');
    expect(timeAgo(now.subtract(const Duration(hours: 3)), now: now), '3h ago');
    expect(timeAgo(now.subtract(const Duration(days: 2)), now: now), '2d ago');
  });
  test('initials', () {
    expect(initials('Ada Lovelace King'), 'AL');
    expect(initials('  zed '), 'Z');
    expect(initials(''), '');
  });
  test('greeting by hour', () {
    expect(greeting(DateTime(2026, 1, 1, 3)), 'Still up');
    expect(greeting(DateTime(2026, 1, 1, 9)), 'Good morning');
    expect(greeting(DateTime(2026, 1, 1, 15)), 'Good afternoon');
    expect(greeting(DateTime(2026, 1, 1, 21)), 'Good evening');
  });
}
