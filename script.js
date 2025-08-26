// ====== Config & Globals ======
const WMAP = {
  0: "☀️ Clear", 1: "🌤 Mainly clear", 2: "⛅ Partly cloudy", 3: "☁️ Overcast",
  45: "🌫 Fog", 48: "🌫 Depositing rime fog",
  51: "🌦 Drizzle", 53: "🌦 Drizzle", 55: "🌦 Drizzle",
  56: "🌧 Freezing drizzle", 57: "🌧 Freezing drizzle",
  61: "🌧 Rain", 63: "🌧 Rain", 65: "🌧 Heavy rain",
  66: "🌧 Freezing rain", 67: "🌧 Freezing rain",
  71: "❄️ Snow", 73: "❄️ Snow", 75: "❄️ Heavy snow", 77: "❄️ Snow grains",
  80: "🌧 Rain showers", 81: "🌧 Rain showers", 82: "🌧 Violent rain",
  85: "❄️ Snow showers", 86: "❄️ Snow showers",
  95: "⛈ Thunderstorm", 96: "⛈ Thunder + hail", 97: "⛈ Thunder + hail"
};
const SUGGEST_MIN = 2;

let hourlyChart, monthlyChart, yearlyChart; // Chart.js instances to destroy on redraw
let lastPlace = { name: "", country: "" };

// ====== Helpers ======
const $ = (sel) => document.querySelector(sel);
const byId = (id) => document.getElementById(id);

function setStatus(msg){ byId("status").textContent = msg || ""; }

function fmtTime(s){ return new Date(s).toLocaleString(); }
function fmtDate(s){ return new Date(s).toLocaleDateString(undefined,{ weekday:"short", month:"short", day:"numeric"}); }
function degToCompass(deg){
  const dirs = ["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"];
  return dirs[Math.round(deg/22.5) % 16];
}
function avg(arr){ return arr.reduce((a,b)=>a+b,0)/arr.length; }
function destroy(chart){ if(chart){ chart.destroy(); } }

// Dynamic backgrounds by weather code
function changeBackground(code){
  document.body.classList.remove("sunny","cloudy","rainy","snow","night");
  if(code === 0){ document.body.classList.add("sunny"); }
  else if([1,2,3,45,48].includes(code)){ document.body.classList.add("cloudy"); }
  else if([51,53,55,61,63,65,66,67,80,81,82,95,96,97].includes(code)){ document.body.classList.add("rainy"); }
  else if([71,73,75,77,85,86].includes(code)){ document.body.classList.add("snow"); }
  else{ document.body.classList.add("night"); }
}

// ====== Section toggle (navbar) ======
document.querySelectorAll(".navlink").forEach(a=>{
  a.addEventListener("click",(e)=>{
    e.preventDefault();
    const id = a.dataset.target;
    document.querySelectorAll(".section").forEach(s=>s.classList.add("hidden"));
    byId(id).classList.remove("hidden");
    document.querySelectorAll(".navlink").forEach(x=>x.classList.remove("active"));
    a.classList.add("active");
  });
});

// ====== Theme toggle ======
byId("themeToggle").addEventListener("click", ()=>{
  document.body.classList.toggle("dark");
});

// ====== Search and suggestions ======
const cityInput = byId("cityInput");
const suggestions = byId("suggestions");

let suggestTimer;
cityInput.addEventListener("input", ()=>{
  const q = cityInput.value.trim();
  clearTimeout(suggestTimer);
  if(q.length < SUGGEST_MIN){ suggestions.classList.remove("show"); suggestions.innerHTML = ""; return; }
  suggestTimer = setTimeout(()=>loadSuggestions(q), 200);
});

async function loadSuggestions(q){
  try{
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6`;
    const res = await fetch(url);
    const data = await res.json();
    suggestions.innerHTML = "";
    if(!data.results){ suggestions.classList.remove("show"); return; }
    data.results.forEach(p=>{
      const div = document.createElement("div");
      div.textContent = `${p.name}, ${p.country}`;
      div.addEventListener("click", ()=>{
        suggestions.classList.remove("show");
        cityInput.value = `${p.name}, ${p.country}`;
        fetchAll(p.latitude, p.longitude, p.name, p.country);
      });
      suggestions.appendChild(div);
    });
    suggestions.classList.add("show");
  }catch(e){
    suggestions.classList.remove("show");
  }
}

byId("searchBtn").addEventListener("click", async ()=>{
  const q = cityInput.value.trim();
  if(!q){ return alert("Enter city name"); }
  setStatus("Searching city…");
  try{
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1`;
    const r = await fetch(url); const d = await r.json();
    if(!d.results || !d.results.length){ setStatus("City not found."); return; }
    const { latitude, longitude, name, country } = d.results[0];
    fetchAll(latitude, longitude, name, country);
  }catch(err){ setStatus("Failed to search city."); }
});

// ====== Use My Location (GPS) ======
byId("locBtn").addEventListener("click", ()=>{
  if(!navigator.geolocation){ alert("Geolocation not supported"); return; }
  setStatus("Getting your location…");
  navigator.geolocation.getCurrentPosition(async pos=>{
    const lat = pos.coords.latitude, lon = pos.coords.longitude;
    // Reverse geocoding (best-effort)
    try{
      const rev = await fetch(`https://geocoding-api.open-meteo.com/v1/reverse?latitude=${lat}&longitude=${lon}&count=1`);
      const rd = await rev.json();
      const nm = rd?.results?.[0]?.name || "Your location";
      const ct = rd?.results?.[0]?.country || "";
      fetchAll(lat, lon, nm, ct);
    }catch{
      fetchAll(lat, lon, "Your location", "");
    }
  }, ()=>{
    setStatus("Unable to access location. Please search a city.");
  });
});

// Auto-load: try GPS on first load (silent)
window.addEventListener("load", ()=>{
  if(navigator.geolocation){
    navigator.geolocation.getCurrentPosition(
      pos=>{
        fetchAll(pos.coords.latitude, pos.coords.longitude, "Your location", "");
      },
      ()=>{}
    );
  }
});

// ====== Core fetch & render ======
async function fetchAll(lat, lon, name, country){
  try{
    setStatus("Fetching weather…");
    lastPlace = { name, country };

    // Build Open-Meteo URL
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
      + `&timezone=auto&current_weather=true`
      + `&hourly=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m`
      + `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset,wind_speed_10m_max`;

    const res = await fetch(url);
    const data = await res.json();

    if(!data || !data.current_weather){ setStatus("No data."); return; }

    renderCurrent(data);
    renderHourlyChart(data);
    renderDaily(data);
    renderMonthlyChart(data);
    renderYearlyChart(data);

    changeBackground(data.current_weather.weathercode);
    setStatus(`${name}${country?`, ${country}`:""} loaded.`);
  }catch(err){
    console.error(err);
    setStatus("Error fetching weather.");
  }
}

// ====== Renderers ======
function renderCurrent(d){
  const c = d.current_weather;
  const place = `${lastPlace.name}${lastPlace.country?`, ${lastPlace.country}`:""}`;
  byId("place").textContent = place;
  byId("condition").textContent = WMAP[c.weathercode] || "Weather";
  byId("temp").textContent = `${c.temperature}°C`;
  byId("feels").textContent = `💡 Feels ~ ${c.temperature}°C (Open-Meteo no feels_like)`;
  byId("time").textContent = `⏱ ${fmtTime(c.time)}`;
  byId("wind").textContent = `${c.windspeed} km/h`;
  byId("winddir").textContent = degToCompass(c.winddirection);

  // Daily aggregates (index 0 is today)
  const humHourly = d.hourly?.relative_humidity_2m || [];
  byId("hum").textContent = humHourly.length ? `${Math.round(avg(humHourly.slice(0,24)))}%` : "—";
  byId("sunrise").textContent = d.daily?.sunrise?.[0] ? new Date(d.daily.sunrise[0]).toLocaleTimeString() : "—";
  byId("sunset").textContent = d.daily?.sunset?.[0] ? new Date(d.daily.sunset[0]).toLocaleTimeString() : "—";
  byId("precipDay").textContent = d.daily?.precipitation_sum?.[0] != null ? `${d.daily.precipitation_sum[0]} mm` : "—";
}

function renderDaily(d){
  const grid = byId("dailyGrid");
  grid.innerHTML = "";
  const days = d.daily?.time || [];
  days.forEach((date, i)=>{
    const el = document.createElement("div");
    el.className = "day";
    const icon = WMAP[d.daily.weathercode?.[i]] || "🌦";
    const min = d.daily.temperature_2m_min?.[i];
    const max = d.daily.temperature_2m_max?.[i];
    const pr  = d.daily.precipitation_sum?.[i];
    const windMax = d.daily.wind_speed_10m_max?.[i];
    el.innerHTML = `
      <div><strong>${fmtDate(date)}</strong></div>
      <div>${icon}</div>
      <div>🌡 ${min}°C – ${max}°C</div>
      <div>💨 Max wind: ${windMax ?? "—"} km/h</div>
      <div>🌧 ${pr ?? 0} mm</div>
    `;
    grid.appendChild(el);
  });
}

function renderHourlyChart(d){
  const t = d.hourly?.time || [];
  const temp = d.hourly?.temperature_2m || [];
  const hum = d.hourly?.relative_humidity_2m || [];
  const wind = d.hourly?.wind_speed_10m || [];
  const precip = d.hourly?.precipitation || [];

  // Limit to next 24 hours
  const labels = t.slice(0,24).map(x=>new Date(x).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"}));
  const dsTemp = temp.slice(0,24);
  const dsHum = hum.slice(0,24);
  const dsWind = wind.slice(0,24);
  const dsPre = precip.slice(0,24);

  destroy(hourlyChart);
  const ctx = byId("hourlyChart").getContext("2d");
  hourlyChart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "Temp (°C)", data: dsTemp, borderWidth: 2, tension: .25 },
        { label: "Humidity (%)", data: dsHum, borderWidth: 2, tension: .25 },
        { label: "Wind (km/h)", data: dsWind, borderWidth: 2, tension: .25 },
        { label: "Precip (mm)", data: dsPre, borderWidth: 2, tension: .25 }
      ]
    },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: true } },
      scales: { x: { ticks: { maxRotation: 0 } } }
    }
  });
}

function renderMonthlyChart(d){
  // Build daily average temps, group into weeks (~7-day buckets)
  const min = d.daily?.temperature_2m_min || [];
  const max = d.daily?.temperature_2m_max || [];
  const days = d.daily?.time || [];
  if(!days.length){ return; }
  const dailyAvg = min.map((m,i)=> (m + max[i]) / 2);

  const weeklyAverages = [];
  for(let i=0; i<dailyAvg.length; i+=7){
    const slice = dailyAvg.slice(i, i+7);
    if(slice.length){
      weeklyAverages.push(+avg(slice).toFixed(1));
    }
  }
  const labels = weeklyAverages.map((_,i)=>`Week ${i+1}`);

  destroy(monthlyChart);
  const ctx = byId("monthlyChart").getContext("2d");
  monthlyChart = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets: [{ label: "Avg Temp (°C)", data: weeklyAverages }] },
    options: { responsive: true, plugins: { legend: { display: true } } }
  });
}

function renderYearlyChart(d){
  // Use available daily range as "trend"
  const min = d.daily?.temperature_2m_min || [];
  const max = d.daily?.temperature_2m_max || [];
  const dates = d.daily?.time || [];
  if(!dates.length){ return; }
  const dailyAvg = min.map((m,i)=> ((m + max[i]) / 2).toFixed(1));

  destroy(yearlyChart);
  const ctx = byId("yearlyChart").getContext("2d");
  yearlyChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: dates.map(d => new Date(d).toLocaleDateString()),
      datasets: [{ label: "Daily Avg (°C)", data: dailyAvg, borderWidth: 2, tension: .25 }]
    },
    options: { responsive: true, plugins: { legend: { display: true } } }
  });
}
