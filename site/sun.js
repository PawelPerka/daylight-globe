// Sun position after the NOAA solar equations (Meeus). Angles in degrees, times in ms UTC.
window.Sun = (() => {
  const R = Math.PI / 180, DAY = 864e5;
  const sin = d => Math.sin(d * R), cos = d => Math.cos(d * R);
  const HORIZON = -0.833; // sun's centre at sunrise: 34' of refraction + 16' of solar radius

  // Declination, and equation of time in minutes.
  function position(ms) {
    const T = (ms / DAY + 2440587.5 - 2451545) / 36525;
    const L = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
    const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
    const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    const C = sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + sin(2 * M) * (0.019993 - 0.000101 * T) + sin(3 * M) * 0.000289;
    const omega = 125.04 - 1934.136 * T;
    const lambda = L + C - 0.00569 - 0.00478 * sin(omega);
    const eps = 23.4392911 - 0.0130042 * T + 0.00256 * cos(omega);
    const decl = Math.asin(sin(eps) * sin(lambda)) / R;
    const y = Math.tan(eps / 2 * R) ** 2;
    const eot = 4 / R * (y * sin(2 * L) - 2 * e * sin(M) + 4 * e * y * sin(M) * cos(2 * L) - y * y / 2 * sin(4 * L) - 1.25 * e * e * sin(2 * M));
    return { decl, eot };
  }

  // Point where the sun is overhead: [lon, lat].
  function overhead(ms) {
    const { decl, eot } = position(ms);
    const minutes = (ms % DAY) / 6e4;
    let lon = -(minutes + eot - 720) / 4;
    lon = ((lon + 540) % 360) - 180;
    return [lon, decl];
  }

  // Sunrise, sunset (ms UTC) and hours of daylight on a calendar date (given as its UTC midnight) at a place.
  // Also solar noon, and `high`: the angle of the sun's centre above the horizon then, without refraction.
  // With 0 or 24 hours of daylight there is no sunrise or sunset, and rise and set are null.
  function day(date, lat, lon) {
    const noonBase = date + (720 - 4 * lon) * 6e4;
    const noon = noonBase - position(noonBase).eot * 6e4;
    lat = Math.max(-89.99, Math.min(89.99, lat));
    const half = ms => { // hours from noon to the horizon, using the sun's place at `ms`
      const d = position(ms).decl;
      const c = (sin(HORIZON) - sin(lat) * sin(d)) / (cos(lat) * cos(d));
      return Math.acos(Math.max(-1, Math.min(1, c))) / R / 15;
    };
    let rise = half(noon), set = rise;
    for (let i = 0; i < 4; i++) { rise = half(noon - rise * 36e5); set = half(noon + set * 36e5); }
    const h = rise + set, crosses = h > 0 && h < 24;
    return { h, noon, high: 90 - Math.abs(lat - position(noon).decl), rise: crosses ? noon - rise * 36e5 : null, set: crosses ? noon + set * 36e5 : null };
  }
  return { position, overhead, day };
})();
