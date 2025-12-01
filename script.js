/* EASYFLY – REAL AERODATABOX + FULL ERROR DETAILS */

// ================= CONFIG =================

const RAPIDAPI_KEY = "05120d0619mshbf8a5b27be89422p1f835bjsn00ec12905763"; // <- yahan apni original key daalo
const API_BASE = "https://aerodatabox.p.rapidapi.com";
const INR_TO_USD = 86;

// =============== DOM ELEMENTS ===============

const form = document.getElementById("searchForm");
const errorEl = document.getElementById("formError");
const statusEl = document.getElementById("searchStatus");
const resultsEl = document.getElementById("apiResults");

const fromInput = document.getElementById("from");
const toInput = document.getElementById("to");
const dateInput = document.getElementById("date");
const returnDateInput = document.getElementById("returnDate");
const passengersInput = document.getElementById("passengers");

// set today as default date
(function setToday() {
  if (!dateInput) return;
  const today = new Date().toISOString().split("T")[0];
  dateInput.value = today;
})();

// =============== HELPERS ===============

function showError(msg, focusEl) {
  errorEl.hidden = false;
  errorEl.textContent = msg || "Something went wrong.";
  if (focusEl && typeof focusEl.focus === "function") {
    focusEl.focus();
  }
}

function clearError() {
  errorEl.hidden = true;
  errorEl.textContent = "";
}

function setStatus(msg) {
  statusEl.textContent = msg || "";
}

// generic GET
async function apiGet(path, params) {
  const url = new URL(API_BASE + path);
  if (params) {
    Object.entries(params).forEach(([k, v]) =>
      url.searchParams.set(k, String(v))
    );
  }

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      "X-RapidAPI-Key": RAPIDAPI_KEY,
      "X-RapidAPI-Host": "aerodatabox.p.rapidapi.com"
    }
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} – ${text || res.statusText}`);
  }

  return res.json();
}

// =============== API HELPERS ===============

// 1) airport search by term (city/airport)
async function findAirport(term) {
  const data = await apiGet("/airports/search/term", {
    q: term,
    limit: 5
  });

  // RapidAPI sometimes returns array, sometimes { items: [] }
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data.items)
    ? data.items
    : [];

  if (!list.length) {
    throw new Error(`No airport found for "${term}".`);
  }

  const a = list.find((x) => x.iata) || list[0];

  return {
    name: a.name || a.shortName || "",
    city: a.municipalityName || a.city || "",
    iata: a.iata || a.icao || "",
    icao: a.icao || "",
    country: a.countryCode || ""
  };
}

// 2) distance-time by IATA codes
async function getDistanceTime(fromIata, toIata) {
  return apiGet(
    `/airports/iata/${encodeURIComponent(
      fromIata
    )}/distance-time/${encodeURIComponent(toIata)}`,
    {
      // ML model optional, free tier pe bhi kaam karta hai
      flightTimeModel: "ML01"
    }
  );
}

// 3) extract distance KM from different shapes
function extractKm(obj) {
  if (!obj || typeof obj !== "object") return null;

  if (typeof obj.distanceKm === "number") return obj.distanceKm;

  if (
    obj.greatCircleDistance &&
    typeof obj.greatCircleDistance.km === "number"
  ) {
    return obj.greatCircleDistance.km;
  }

  if (obj.distance && typeof obj.distance.km === "number") {
    return obj.distance.km;
  }

  return null;
}

// 4) extract duration string from different shapes
function extractDuration(obj) {
  if (!obj || typeof obj !== "object") return "--";

  if (typeof obj.flightTime === "string") return obj.flightTime;

  if (obj.flightTimes && typeof obj.flightTimes.total === "string") {
    return obj.flightTimes.total;
  }

  if (typeof obj.flightTimeMinutes === "number") {
    const mins = obj.flightTimeMinutes;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${m}m`;
  }

  return "--";
}

// render result card
function renderResultCard({
  from,
  to,
  date,
  returnDate,
  passengers,
  km,
  duration,
  usd,
  inr
}) {
  resultsEl.innerHTML = `
    <div class="result-card">
      <div class="result-title">
        ${from.city || from.name || from.iata} → ${to.city || to.name || to.iata}
      </div>
      <div class="result-sub">
        ${from.iata} → ${to.iata}
      </div>

      <div class="result-price">$${usd}</div>
      <div class="result-price-sub">(approx ₹${inr})</div>

      <div class="result-meta">
        <div><b>Distance:</b> ${km.toLocaleString("en-US")} km</div>
        <div><b>Duration:</b> ${duration}</div>
        <div><b>Departure:</b> ${date}</div>
        <div><b>Return:</b> ${returnDate || "-"}</div>
        <div><b>Passengers:</b> ${passengers}</div>
      </div>
    </div>
  `;

  // accessibility: move focus to results
  resultsEl.focus();
}

// =============== FORM SUBMIT ===============

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearError();
  setStatus("");

  const fromText = fromInput.value.trim();
  const toText = toInput.value.trim();
  const date = dateInput.value;
  const returnDate = returnDateInput.value;
  const passengers = passengersInput.value;

  // basic validation with single error box
  if (!fromText) {
    showError("Please enter a departure airport or city.", fromInput);
    return;
  }
  if (!toText) {
    showError("Please enter a destination airport or city.", toInput);
    return;
  }
  if (!date) {
    showError("Please select a departure date.", dateInput);
    return;
  }

  resultsEl.innerHTML = "";
  setStatus("Searching airports & distance...");

  try {
    // 1) find airports
    const [fromAirport, toAirport] = await Promise.all([
      findAirport(fromText),
      findAirport(toText)
    ]);

    if (!fromAirport.iata || !toAirport.iata) {
      throw new Error(
        "Airport missing IATA code. Try a major commercial airport like DEL, DXB, BOM, SIN."
      );
    }

    // 2) get distance & time
    const dist = await getDistanceTime(fromAirport.iata, toAirport.iata);
    console.log("Distance-time response:", dist);

    const km = extractKm(dist);
    const duration = extractDuration(dist);

    if (!km) {
      throw new Error(
        "Distance not available for this route. Try another airport pair."
      );
    }

    // 3) fare estimate from distance
    const inr = Math.max(1000, Math.round(km * 5));
    const usd = (inr / INR_TO_USD).toFixed(2);

    renderResultCard({
      from: fromAirport,
      to: toAirport,
      date,
      returnDate,
      passengers,
      km,
      duration,
      usd,
      inr: inr.toLocaleString("en-IN")
    });

    setStatus("Result loaded successfully.");
  } catch (err) {
    console.error("EasyFly API error:", err);
    showError(
      "API error: " +
        (err && err.message
          ? err.message
          : "Please check your RapidAPI key and try again.")
    );
    setStatus("");
  }
});
