import 'package:flutter/material.dart';

/// Material 3, original SoundWave branding. Dark is the primary experience; both themes keep AA contrast.
class AppColors {
  static const brand = Color(0xFF8B6DFF);
  static const brandLight = Color(0xFF5B3DF5);
  static const accent = Color(0xFF22D3EE);
  static const bgDark = Color(0xFF0B0B12);
  static const surfaceDark = Color(0xFF14141F);
  static const surface2Dark = Color(0xFF1C1C2B);
}

class AppTheme {
  static ThemeData dark() {
    final scheme = ColorScheme.fromSeed(brightness: Brightness.dark, seedColor: AppColors.brand).copyWith(
      primary: AppColors.brand, secondary: AppColors.accent, surface: AppColors.surfaceDark, surfaceContainerHighest: AppColors.surface2Dark,
      onPrimary: AppColors.bgDark, error: const Color(0xFFFF6B81),
    );
    return _base(scheme, AppColors.bgDark);
  }

  static ThemeData light() {
    final scheme = ColorScheme.fromSeed(brightness: Brightness.light, seedColor: AppColors.brandLight).copyWith(primary: AppColors.brandLight, secondary: const Color(0xFF0891B2), error: const Color(0xFFC81E4A));
    return _base(scheme, const Color(0xFFF7F7FB));
  }

  static ThemeData _base(ColorScheme scheme, Color bg) {
    final text = Typography.material2021(platform: TargetPlatform.android).white.apply(bodyColor: scheme.onSurface, displayColor: scheme.onSurface);
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: bg,
      textTheme: scheme.brightness == Brightness.dark ? text : null,
      appBarTheme: AppBarTheme(backgroundColor: bg, surfaceTintColor: Colors.transparent, elevation: 0, centerTitle: false),
      navigationBarTheme: NavigationBarThemeData(backgroundColor: scheme.surface, indicatorColor: scheme.primary.withValues(alpha: 0.18), labelBehavior: NavigationDestinationLabelBehavior.alwaysShow),
      inputDecorationTheme: InputDecorationTheme(
        filled: true, fillColor: scheme.surfaceContainerHighest,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: scheme.outlineVariant)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: scheme.primary, width: 2)),
        errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: scheme.error)),
      ),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(shape: const StadiumBorder(), padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 14))),
      outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(shape: const StadiumBorder(), padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 14))),
      cardTheme: CardThemeData(color: scheme.surfaceContainerHighest, elevation: 0, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
      sliderTheme: const SliderThemeData(trackHeight: 3, thumbShape: RoundSliderThumbShape(enabledThumbRadius: 6)),
      snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
    );
  }
}

/// Deterministic gradient per id so items without artwork stay distinct and stable.
LinearGradient gradientFor(String seed) {
  var h = 0;
  for (final c in seed.codeUnits) {
    h = (h * 31 + c) & 0x7fffffff;
  }
  return LinearGradient(
    begin: Alignment.topLeft, end: Alignment.bottomRight,
    colors: [HSLColor.fromAHSL(1, (h % 360).toDouble(), 0.7, 0.45).toColor(), HSLColor.fromAHSL(1, ((h + 60) % 360).toDouble(), 0.7, 0.35).toColor()],
  );
}
