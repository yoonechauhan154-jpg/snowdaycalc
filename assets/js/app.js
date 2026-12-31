(function () {
  'use strict';

  var GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
  var FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

  var RING_CIRCUMFERENCE = 339;

  var el = {
    form: document.getElementById('calc-form'),
    location: document.getElementById('location'),
    schoolType: document.getElementById('school-type'),
    strictness: document.getElementById('strictness'),
    submit: document.getElementById('submit-btn'),
    error: document.getElementById('error-message'),
    results: document.getElementById('results'),
    ring: document.querySelector('.ring-progress'),
    probNumber: document.getElementById('prob-number'),
    verdict: document.getElementById('prob-verdict'),
    explanation: document.getElementById('prob-explanation'),
    forecastMini: document.getElementById('forecast-mini'),
    forecastDays: document.getElementById('forecast-days'),
    share: document.getElementById('share-btn')
  };

  var lastResult = null;

  var SCHOOL_MULTIPLIER = { public: 1.0, private: 0.85, college: 0.9 };

  var SCHOOL_LABEL = {
    public: 'public school',
    private: 'private school',
    college: 'college'
  };

  var WMO_EMOJI = {
    0: ['☀️', 'Clear'],
    1: ['🌤️', 'Mostly clear'],
    2: ['⛅', 'Partly cloudy'],
    3: ['☁️', 'Overcast'],
    45: ['🌫️', 'Fog'],
    48: ['🌫️', 'Freezing fog'],
    51: ['🌦️', 'Light drizzle'],
    53: ['🌦️', 'Drizzle'],
    55: ['🌧️', 'Heavy drizzle'],
    56: ['🧊', 'Freezing drizzle'],
    57: ['🧊', 'Freezing drizzle'],
    61: ['🌧️', 'Light rain'],
    63: ['🌧️', 'Rain'],
    65: ['🌧️', 'Heavy rain'],
    66: ['🧊', 'Freezing rain'],
    67: ['🧊', 'Freezing rain'],
    71: ['🌨️', 'Light snow'],
    73: ['🌨️', 'Snow'],
    75: ['❄️', 'Heavy snow'],
    77: ['🌨️', 'Snow grains'],
    80: ['🌦️', 'Light showers'],
    81: ['🌧️', 'Showers'],
    82: ['🌧️', 'Heavy showers'],
    85: ['🌨️', 'Snow showers'],
    86: ['❄️', 'Heavy snow showers'],
    95: ['⛈️', 'Thunderstorm'],
    96: ['⛈️', 'Storm with hail'],
    99: ['⛈️', 'Severe storm']
  };

  var FREEZING_CODES = [56, 57, 66, 67];
  var FROZEN_RAIN_CODES = [66, 67];

  var SIM_TIMEZONE = 'America/New_York';

  var SIM_SCENARIOS = {
    storm: {
      label: 'Demo — Heavy Overnight Snow',
      hours: { 0: 1.2, 1: 1.5, 2: 1.6, 3: 1.5, 4: 1.2 },
      windChill: 22, wind: 28, code: 73,
      daily: [{ code: 73, hi: 30, lo: 20, snow: 7.5 },
              { code: 73, hi: 28, lo: 18, snow: 3.2 },
              { code: 3, hi: 34, lo: 22, snow: 0 }]
    },
    blizzard: {
      label: 'Demo — Blizzard, Freezing Rain, Extreme Cold',
      hours: { 0: 1.5, 1: 1.8, 2: 2.0, 3: 1.7, 4: 1.5, 5: 0.8 },
      windChill: -25, wind: 45, code: 66,
      daily: [{ code: 66, hi: 24, lo: 12, snow: 9.3 },
              { code: 75, hi: 20, lo: 8, snow: 4.0 },
              { code: 71, hi: 26, lo: 14, snow: 1.1 }]
    },
    ice: {
      label: 'Demo — Freezing Rain, No Snow',
      hours: { 1: 0.2, 2: 0.25, 3: 0.2, 4: 0.15, 5: 0.1 },
      windChill: 29, wind: 18, code: 66,
      daily: [{ code: 66, hi: 33, lo: 26, snow: 0 },
              { code: 61, hi: 40, lo: 30, snow: 0 },
              { code: 3, hi: 45, lo: 32, snow: 0 }]
    },
    cold: {
      label: 'Demo — Extreme Cold, No Snow',
      hours: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
      windChill: -22, wind: 24, code: 3,
      coldHours: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
      daily: [{ code: 3, hi: 12, lo: -4, snow: 0 },
              { code: 3, hi: 15, lo: -2, snow: 0 },
              { code: 71, hi: 20, lo: 4, snow: 0.8 }]
    },
    marginal: {
      label: 'Demo — Light Overnight Snow',
      hours: { 3: 0.3, 4: 0.2 },
      windChill: 31, wind: 12, code: 73,
      daily: [{ code: 73, hi: 34, lo: 24, snow: 0.5 },
              { code: 3, hi: 36, lo: 25, snow: 0 },
              { code: 3, hi: 38, lo: 26, snow: 0 }]
    },
    clear: {
      label: 'Demo — Clear and Mild',
      hours: {},
      windChill: 48, wind: 8, code: 1,
      daily: [{ code: 1, hi: 55, lo: 40, snow: 0 },
              { code: 1, hi: 58, lo: 42, snow: 0 },
              { code: 2, hi: 60, lo: 44, snow: 0 }]
    }
  };

  function todayISOInZone(tz) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date());
    } catch (e) {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function addDaysISO(iso, n) {
    var p = iso.split('-').map(Number);
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    dt.setUTCDate(dt.getUTCDate() + n);
    return dt.toISOString().slice(0, 10);
  }

  function buildSyntheticForecast(key) {
    var s = SIM_SCENARIOS[key];
    if (!s) return null;

    var day0 = todayISOInZone(SIM_TIMEZONE);
    var time = [], snowfall = [], apparent = [], codes = [], wind = [], temp = [], precip = [];

    for (var d = 0; d < 4; d++) {
      var dateStr = addDaysISO(day0, d);
      for (var h = 0; h < 24; h++) {
        time.push(dateStr + 'T' + String(h).padStart(2, '0') + ':00');
        var inch = (d === 1 && s.hours[h] !== undefined) ? s.hours[h] : 0;
        var isColdHour = !s.coldHours || s.coldHours.indexOf(h) !== -1;
        snowfall.push(inch);
        apparent.push(isColdHour ? s.windChill : s.windChill + 22);
        temp.push(isColdHour ? s.windChill + 3 : s.windChill + 25);
        codes.push(inch > 0 || (d === 1 && h >= 0 && h <= 7) ? s.code : 3);
        wind.push(h >= 0 && h <= 8 ? s.wind : Math.round(s.wind * 0.4));
        precip.push(inch > 0 ? inch * 0.4 : 0);
      }
    }

    var daily = {
      time: [day0, addDaysISO(day0, 1), addDaysISO(day0, 2), addDaysISO(day0, 3)],
      weather_code: [s.daily[0].code, s.daily[1].code, s.daily[2].code, s.daily[2].code],
      temperature_2m_max: [s.daily[0].hi, s.daily[1].hi, s.daily[2].hi, s.daily[2].hi],
      temperature_2m_min: [s.daily[0].lo, s.daily[1].lo, s.daily[2].lo, s.daily[2].lo],
      snowfall_sum: [s.daily[0].snow, s.daily[1].snow, s.daily[2].snow, 0],
      precipitation_sum: [s.daily[0].snow * 0.4, s.daily[1].snow * 0.4, s.daily[2].snow * 0.4, 0]
    };

    return {
      hourly: {
        time: time, snowfall: snowfall, apparent_temperature: apparent,
        weather_code: codes, wind_speed_10m: wind,
        temperature_2m: temp, precipitation: precip
      },
      daily: daily,
      __simulated: true
    };
  }

  function currentHourInZone(timeZone) {
    try {
      var s = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone, hour: '2-digit', hour12: false
      }).format(new Date());
      return parseInt(s, 10) % 24;
    } catch (e) {
      return new Date().getHours();
    }
  }

  function fetchJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('Request failed (' + r.status + ')');
      return r.json();
    });
  }

  function geocode(query) {
    var trimmed = query.trim();
    var tries = [
      GEO_URL + '?name=' + encodeURIComponent(trimmed) + '&count=1&language=en&format=json&countryCode=US',
      GEO_URL + '?name=' + encodeURIComponent(trimmed) + '&count=1&language=en&format=json'
    ];

    return tries.reduce(function (chain, url) {
      return chain.catch(function () {
        return fetchJSON(url);
      });
    }, Promise.reject()).then(function (data) {
      if (!data.results || !data.results.length) {
        throw new Error('We could not find "' + trimmed + '". Try a US ZIP code or a city name.');
      }
      var r = data.results[0];
      return {
        name: r.name,
        state: r.admin1 || '',
        country: r.country || '',
        lat: r.latitude,
        lon: r.longitude,
        timezone: r.timezone
      };
    });
  }

  function fetchForecast(lat, lon, timezone) {
    var params = [
      'latitude=' + lat,
      'longitude=' + lon,
      'hourly=temperature_2m,apparent_temperature,precipitation,snowfall,weather_code,wind_speed_10m',
      'daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,precipitation_sum',
      'temperature_unit=fahrenheit',
      'wind_speed_unit=mph',
      'precipitation_unit=inch',
      'timezone=' + encodeURIComponent(timezone),
      'forecast_days=4'
    ].join('&');

    return fetchJSON(FORECAST_URL + '?' + params);
  }

  function snowfallScore(inches) {
    if (inches <= 0) return 0;
    if (inches < 0.5) return 7;
    if (inches < 1) return 15;
    if (inches < 2) return 24;
    if (inches < 3) return 32;
    if (inches < 4) return 38;
    if (inches < 6) return 46;
    if (inches < 8) return 52;
    return 58;
  }

  function coldScore(windChillF) {
    if (windChillF === null) return 0;
    if (windChillF >= 32) return 0;
    if (windChillF >= 25) return 5;
    if (windChillF >= 20) return 12;
    if (windChillF >= 10) return 20;
    if (windChillF >= 0) return 26;
    return 30;
  }

  function iceScore(codes) {
    var hasRain = false;
    var hasFrozenRain = false;
    var hasFreezingDrizzle = false;
    codes.forEach(function (c) {
      if (FROZEN_RAIN_CODES.indexOf(c) !== -1) hasFrozenRain = true;
      else if (FREEZING_CODES.indexOf(c) !== -1) hasFreezingDrizzle = true;
      else if (c >= 51 && c <= 67) hasRain = true;
    });
    if (hasFrozenRain) return 25;
    if (hasFreezingDrizzle) return 17;
    if (hasRain) return 4;
    return 0;
  }

  function windScore(mph) {
    if (mph < 15) return 0;
    if (mph < 25) return 4;
    if (mph < 35) return 7;
    return 10;
  }

  function timingScore(overnightInches, windowInches) {
    if (windowInches <= 0) return 0;
    var share = overnightInches / windowInches;
    if (share >= 0.8) return 25;
    if (share <= 0.15) return 6;
    return 6 + (share * 19);
  }

  function analyze(forecast, place, schoolType, strictness) {
    var h = forecast.hourly;
    var times = h.time;
    var today = times[0].slice(0, 10);
    var tomorrowStart = -1;
    for (var i = 0; i < times.length; i++) {
      if (times[i].slice(0, 10) !== today) { tomorrowStart = i; break; }
    }
    if (tomorrowStart === -1) tomorrowStart = 24;

    var nowIndex = Math.min(currentHourInZone(place.timezone), times.length - 1);
    var windowEnd = Math.min(tomorrowStart + 7, times.length - 1);
    var overnightEnd = Math.min(tomorrowStart + 7, times.length - 1);

    var windowSnow = 0;
    var overnightSnow = 0;
    var windowCodes = [];
    var minWindChill = null;
    var maxWind = 0;

    for (var j = nowIndex; j <= windowEnd; j++) {
      var s = h.snowfall[j];
      if (s === null || s === undefined) s = 0;
      windowSnow += s;
      if (j <= overnightEnd && j >= tomorrowStart) overnightSnow += s;
      if (h.weather_code[j] !== null && h.weather_code[j] !== undefined) windowCodes.push(h.weather_code[j]);
      var wc = h.apparent_temperature[j];
      if (wc !== null && wc !== undefined) {
        if (minWindChill === null || wc < minWindChill) minWindChill = wc;
      }
      var w = h.wind_speed_10m[j];
      if (w !== null && w !== undefined && w > maxWind) maxWind = w;
    }

    var snow = snowfallScore(windowSnow);
    var timing = timingScore(overnightSnow, windowSnow);
    var cold = coldScore(minWindChill);
    var ice = iceScore(windowCodes);
    var wind = windScore(maxWind);

    var raw = snow + timing + cold + ice + wind;

    var allComponentsZero = snow === 0 && timing === 0 && cold === 0 && ice === 0 && wind === 0;

    var base = (raw / 148) * 100;

    var strictMult = 0.4 + (strictness / 100) * 1.2;
    var schoolMult = SCHOOL_MULTIPLIER[schoolType] || 1;

    var probability = base * strictMult * schoolMult;

    if (allComponentsZero) probability = 0;

    probability = Math.max(0, Math.min(100, Math.round(probability)));

    return {
      probability: probability,
      parts: {
        snow: snow, timing: timing, cold: cold, ice: ice, wind: wind
      },
      data: {
        windowSnow: windowSnow,
        overnightSnow: overnightSnow,
        minWindChill: minWindChill,
        maxWind: maxWind,
        windowCodes: windowCodes
      },
      place: place,
      schoolType: schoolType,
      strictness: strictness,
      forecast: forecast
    };
  }

  function buildExplanation(r) {
    var d = r.data;
    var reasons = [];

    if (d.windowSnow >= 6) {
      reasons.push('Heavy snowfall of ' + fmtInches(d.windowSnow) + ' expected before the school day');
    } else if (d.windowSnow >= 2) {
      reasons.push('Around ' + fmtInches(d.windowSnow) + ' of snow expected before the bell');
    } else if (d.windowSnow > 0) {
      reasons.push('Light snow of ' + fmtInches(d.windowSnow) + ' in the forecast');
    }

    if (d.overnightSnow > 0 && d.windowSnow > 0 && d.overnightSnow / d.windowSnow >= 0.7) {
      reasons.push('most of it falls overnight between midnight and 7 AM, before plows can react');
    }

    if (d.minWindChill !== null && d.minWindChill < 32) {
      if (d.minWindChill < -20) {
        reasons.push('wind chill drops to ' + Math.round(d.minWindChill) + ' °F, a serious cold-safety risk');
      } else if (d.minWindChill < 0) {
        reasons.push('wind chill falls to ' + Math.round(d.minWindChill) + ' °F');
      } else {
        reasons.push('temperatures stay below freezing, wind chill around ' + Math.round(d.minWindChill) + ' °F');
      }
    }

    if (d.windowCodes.some(function (c) { return FROZEN_RAIN_CODES.indexOf(c) !== -1; })) {
      reasons.push('freezing rain is in the mix, which shuts roads down fast');
    }

    if (d.maxWind >= 25) {
      reasons.push('winds around ' + Math.round(d.maxWind) + ' mph add blizzard conditions');
    }

    if (reasons.length === 0) {
      return 'Nothing troubling in the forecast: no meaningful snow, ice, or dangerous cold overnight. The odds of a closure are low.';
    }

    var sentence = reasons.join('; ');
    return sentence.charAt(0).toUpperCase() + sentence.slice(1) + '.';
  }

  function fmtInches(n) {
    if (n >= 1) return n.toFixed(1).replace(/\.0$/, '') + '"';
    return (n * 2).toFixed(1).replace(/\.0$/, '') + ' in';
  }

  function snowLabel(n) {
    if (n <= 0) return 'no snow';
    return fmtInches(n) + ' snow';
  }

  function verdictFor(p) {
    if (p >= 80) return { text: 'Almost certain — start the celebration 🎉', color: 'var(--high)' };
    if (p >= 60) return { text: 'Looking very likely ❄️', color: 'var(--high)' };
    if (p >= 40) return { text: 'Genuinely uncertain, coin-flip odds 🤔', color: 'var(--mid)' };
    if (p >= 20) return { text: 'Probably not, but keep an eye on it 👀', color: 'var(--mid)' };
    if (p >= 5) return { text: 'Looking like a normal school day ✅', color: 'var(--low)' };
    return { text: 'No chance. School is definitely on 🏫', color: 'var(--low)' };
  }

  function renderChips(r) {
    var chips = [];
    var d = r.data;

    chips.push({ text: snowLabel(d.windowSnow), cls: d.windowSnow >= 2 ? 'pos' : '' });
    if (d.overnightSnow > 0) {
      chips.push({ text: fmtInches(d.overnightSnow) + ' overnight', cls: 'neutral' });
    }
    if (d.minWindChill !== null) {
      chips.push({
        text: 'feels like ' + Math.round(d.minWindChill) + '°F',
        cls: d.minWindChill < 20 ? 'pos' : ''
      });
    }
    if (d.maxWind >= 15) {
      chips.push({ text: Math.round(d.maxWind) + ' mph wind', cls: d.maxWind >= 30 ? 'pos' : '' });
    }
    chips.push({ text: SCHOOL_LABEL[r.schoolType] });

    var ul = document.createElement('ul');
    ul.className = 'factor-chips';
    chips.forEach(function (c) {
      var li = document.createElement('li');
      li.textContent = c.text;
      if (c.cls) li.className = c.cls;
      ul.appendChild(li);
    });
    el.verdict.parentNode.insertBefore(ul, el.explanation);
  }

  function renderThreeDay(forecast) {
    var d = forecast.daily;
    var names = ['Today', 'Tomorrow', 'Day after'];
    el.forecastDays.innerHTML = '';

    for (var i = 0; i < Math.min(3, d.time.length); i++) {
      var code = d.weather_code[i];
      var meta = WMO_EMOJI[code] || ['🌡️', '—'];
      var snow = d.snowfall_sum[i] || 0;

      var div = document.createElement('div');
      div.className = 'fc-day' + (i === 0 ? ' today' : '');

      var name = document.createElement('div');
      name.className = 'fc-name';
      name.textContent = names[i];
      div.appendChild(name);

      var emoji = document.createElement('div');
      emoji.className = 'fc-emoji';
      emoji.textContent = meta[0];
      emoji.title = meta[1];
      div.appendChild(emoji);

      var temps = document.createElement('div');
      temps.className = 'fc-temps';
      temps.textContent = Math.round(d.temperature_2m_max[i]) + '° / ' + Math.round(d.temperature_2m_min[i]) + '°';
      div.appendChild(temps);

      var snowEl = document.createElement('div');
      snowEl.className = 'fc-snow';
      snowEl.textContent = snowLabel(snow);
      div.appendChild(snowEl);

      el.forecastDays.appendChild(div);
    }

    el.forecastMini.hidden = false;
  }

  function render(r) {
    lastResult = r;

    var old = document.querySelector('.factor-chips');
    if (old) old.remove();

    el.results.hidden = false;
    el.error.hidden = true;

    el.probNumber.textContent = r.probability;

    var v = verdictFor(r.probability);
    el.verdict.textContent = v.text;
    el.ring.style.stroke = v.color;

    el.explanation.textContent = buildExplanation(r);

    renderChips(r);
    renderThreeDay(r.forecast);

    el.ring.style.strokeDasharray = RING_CIRCUMFERENCE;
    el.ring.style.strokeDashoffset = RING_CIRCUMFERENCE;
    void el.ring.getBoundingClientRect();
    el.ring.style.strokeDashoffset = RING_CIRCUMFERENCE * (1 - r.probability / 100);
  }

  function showError(msg) {
    el.error.textContent = msg;
    el.error.hidden = false;
    el.results.hidden = true;
  }

  el.form.addEventListener('submit', function (e) {
    e.preventDefault();

    var query = el.location.value.trim();
    if (!query) {
      showError('Please enter a ZIP code or city name first.');
      return;
    }

    el.submit.classList.add('loading');
    el.submit.disabled = true;
    clearDemoBanner();

    geocode(query)
      .then(function (place) {
        return fetchForecast(place.lat, place.lon, place.timezone).then(function (f) {
          return { place: place, forecast: f };
        });
      })
      .then(function (data) {
        var r = analyze(data.forecast, data.place, el.schoolType.value, parseInt(el.strictness.value, 10));
        render(r);
        el.location.setAttribute('placeholder', data.place.name + (data.place.state ? ', ' + data.place.state : ''));
      })
      .catch(function (err) {
        showError(err && err.message ? err.message : 'Something went wrong. Please try again.');
      })
      .then(function () {
        el.submit.classList.remove('loading');
        el.submit.disabled = false;
      });
  });

  el.share.addEventListener('click', function () {
    if (!lastResult) return;
    var place = lastResult.place;
    var loc = (place.name + (place.state ? ', ' + place.state : ''));
    var text = '❄️ Snow Day Odds for ' + loc + ' (tomorrow): ' +
      lastResult.probability + '% — ' + verdictFor(lastResult.probability).text;
    var url = 'https://snowdaycalc.netlify.app/?loc=' + encodeURIComponent(el.location.value.trim());

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + ' ' + url).then(function () {
        el.share.textContent = 'Copied!';
        setTimeout(function () { el.share.textContent = 'Share Result'; }, 1800);
      });
    }
  });

  var params = new URLSearchParams(window.location.search);

  var LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];
  var IS_LOCAL = LOOPBACK_HOSTS.indexOf(window.location.hostname) !== -1;

  function showDemoBanner(label) {
    var b = document.createElement('div');
    b.className = 'demo-banner';
    b.innerHTML = '<strong>Demo mode</strong> — synthetic data, not a real forecast. ' +
      'Try <code>?sim=storm</code>, <code>?sim=blizzard</code>, <code>?sim=ice</code>, ' +
      '<code>?sim=cold</code>, <code>?sim=marginal</code>, <code>?sim=clear</code>. ' +
      'For live data <a href="./">drop the parameter</a>.';
    el.results.insertBefore(b, el.results.firstChild);
  }

  function clearDemoBanner() {
    var b = el.results.querySelector('.demo-banner');
    if (b) b.remove();
  }

  function runSimulation(key) {
    var s = SIM_SCENARIOS[key];
    var f = buildSyntheticForecast(key);
    if (!s || !f) return false;
    var place = {
      name: s.label, state: '', country: 'Demo',
      lat: 40.7128, lon: -74.006, timezone: SIM_TIMEZONE
    };
    var r = analyze(f, place, el.schoolType.value, parseInt(el.strictness.value, 10));
    render(r);
    showDemoBanner(s.label);
    return true;
  }

  // Demo mode is strictly a local development affordance. On any deployed
  // hostname the parameter is ignored outright, so a visitor can never be shown
  // synthetic weather in place of a real forecast.
  var sim = IS_LOCAL ? params.get('sim') : null;

  if (sim) {
    if (!runSimulation(sim.toLowerCase())) {
      showDemoBanner('Unknown scenario "' + sim + '"');
    }
  }

  var prefill = params.get('loc');
  if (prefill && !sim) {
    el.location.value = prefill;
    el.form.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  window.SnowDayCalc = {
    analyze: analyze,
    buildExplanation: buildExplanation,
    verdictFor: verdictFor,
    verdictColor: function (p) { return verdictFor(p).color; },
    WMO_EMOJI: WMO_EMOJI,
    geocode: geocode,
    fetchForecast: fetchForecast,
    buildSyntheticForecast: buildSyntheticForecast,
    SIM_SCENARIOS: SIM_SCENARIOS,
    isLocalHost: function () { return IS_LOCAL; }
  };
})();
