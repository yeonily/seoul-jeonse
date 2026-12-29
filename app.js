"use strict";

const STORE_KEY = "savedComplexes";
const PAGE = 50;
const $ = (id) => document.getElementById(id);

const complexes = DATA.complexes.map(([gu, dong, name], i) => ({ i, gu, dong, name, key: `${gu}|${dong}|${name}` }));
const deals = DATA.deals.map(([c, area, deposit, floor, date]) => ({ c: complexes[c], area, deposit, floor, date }));
const byKey = new Map(complexes.map((c) => [c.key, c]));

const state = {
  maxDeposit: 30000, // 만원
  minArea: 40,
  gus: new Set(),
  dongs: new Set(), // "구 동"
  level: "gu",
  region: null, // { label, test }
  shown: PAGE,
  compare: new Set(),
};
let saved = loadSaved();

/* ---------- 도우미 ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const won = (v) => {
  const eok = Math.floor(v / 10000);
  const man = Math.round(v % 10000);
  return [eok && `${eok}억`, man && `${man.toLocaleString()}만`].filter(Boolean).join(" ") || "0";
};
const day = (d) => String(d).replace(/(\d{4})(\d\d)(\d\d)/, "$1.$2.$3");
const range = (a, b, unit) => (a === b ? `${a}${unit}` : `${a}~${b}${unit}`);

function median(sorted) {
  const m = sorted.length >> 1;
  return sorted.length % 2 ? sorted[m] : Math.round((sorted[m - 1] + sorted[m]) / 2);
}

function stats(list) {
  const prices = list.map((d) => d.deposit).sort((a, b) => a - b);
  const areas = list.map((d) => d.area);
  const floors = list.map((d) => d.floor);
  return {
    count: list.length,
    min: prices[0],
    median: median(prices),
    max: prices[prices.length - 1],
    area: range(Math.min(...areas), Math.max(...areas), "㎡"),
    floor: range(Math.min(...floors), Math.max(...floors), "층"),
    latest: Math.max(...list.map((d) => d.date)),
  };
}

function groupBy(list, keyOf) {
  const map = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

const fitsArea = (d) => d.area >= state.minArea;
const fitsPrice = (d) => d.deposit <= state.maxDeposit;
const inRegion = (c) =>
  (!state.gus.size || state.gus.has(c.gu)) && (!state.dongs.size || state.dongs.has(`${c.gu} ${c.dong}`));
const matching = () => deals.filter((d) => fitsArea(d) && fitsPrice(d) && inRegion(d.c));

function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($("toast").hidden = true), 2500);
}

/* ---------- 저장 ---------- */
function loadSaved() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE_KEY)) || [];
    return new Set(list.filter((k) => byKey.has(k)));
  } catch {
    return new Set();
  }
}

function storeSaved() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify([...saved]));
  } catch {
    toast("이 브라우저에서는 저장할 수 없습니다. 창을 닫으면 목록이 사라집니다.");
  }
  $("savedCount").textContent = saved.size;
}

function toggleSaved(key) {
  if (saved.has(key)) {
    saved.delete(key);
    state.compare.delete(key);
  } else {
    saved.add(key);
  }
  storeSaved();
}

/* 공유 링크: 주소의 # 뒤에 단지 목록을 담습니다(서버로 전송되지 않는 부분). */
function importShared() {
  if (!location.hash.startsWith("#s=")) return;
  let keys = [];
  try {
    keys = JSON.parse(decodeURIComponent(location.hash.slice(3))).filter((k) => byKey.has(k));
  } catch {
    toast("공유 링크를 읽지 못했습니다.");
  }
  const added = keys.filter((k) => !saved.has(k));
  added.forEach((k) => saved.add(k));
  if (keys.length) {
    storeSaved();
    showTab("saved");
    toast(`공유받은 단지 ${added.length}곳을 추가했습니다.`);
  }
  history.replaceState(null, "", location.pathname + location.search);
}

/* ---------- 출퇴근 시간(직접 입력) ---------- */
// 직장 이름과 시간은 사이트 파일에 넣지 않고 이 브라우저에만 보관합니다.
function readStore(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    toast("이 브라우저에서는 저장할 수 없습니다.");
  }
}
const commute = readStore("commute", {}); // 단지 key -> [분, 분]
const workNames = readStore("workNames", ["", ""]);
const workName = (i) => workNames[i] || `직장 ${i + 1}`;
const minutes = (key, i) => commute[key]?.[i] || "";

function commuteInputs(key) {
  return `<div class="commute">${[0, 1]
    .map(
      (i) => `<label><span data-work-label="${i}">${esc(workName(i))}</span>까지
        <input type="number" inputmode="numeric" min="1" max="300" data-commute="${esc(key)}" data-i="${i}" value="${minutes(key, i)}">분</label>`,
    )
    .join("")}</div>`;
}

/* ---------- 필터 ---------- */
function chip(value, label, selected) {
  return `<button type="button" data-value="${esc(value)}" class="${selected ? "on" : ""}" aria-pressed="${selected}">${selected ? "✓ " : ""}${esc(label)}</button>`;
}

const label = (set) => (!set.size ? "전체" : set.size <= 3 ? [...set].join(", ") : `${set.size}곳`);

function renderChips() {
  const gus = [...new Set(complexes.map((c) => c.gu))].sort((a, b) => a.localeCompare(b, "ko"));
  $("guChips").innerHTML = gus.map((g) => chip(g, g, state.gus.has(g))).join("");
  $("guLabel").textContent = label(state.gus);

  $("dongBox").hidden = !state.gus.size;
  const dongs = [...new Set(complexes.filter((c) => state.gus.has(c.gu)).map((c) => `${c.gu} ${c.dong}`))].sort((a, b) =>
    a.localeCompare(b, "ko"),
  );
  $("dongChips").innerHTML = dongs.map((d) => chip(d, d.split(" ")[1], state.dongs.has(d))).join("");
  $("dongLabel").textContent = label(state.dongs);
}

/* ---------- 지역 순위표 ---------- */
function renderRanking() {
  const keyOf = state.level === "gu" ? (d) => d.c.gu : (d) => `${d.c.gu} ${d.c.dong}`;
  const area = deals.filter((d) => fitsArea(d) && inRegion(d.c));
  const totals = groupBy(area, keyOf);
  const found = area.filter(fitsPrice);

  const rows = [...groupBy(found, keyOf)].map(([name, list]) => ({
    name,
    count: list.length,
    median: median(list.map((d) => d.deposit).sort((a, b) => a - b)),
    ratio: list.length / totals.get(name).length,
  }));
  const sort = $("regionSort").value;
  rows.sort((a, b) => (sort === "median" ? a.median - b.median : b[sort] - a[sort]) || b.count - a.count);

  $("summary").innerHTML = found.length
    ? `조건에 맞는 전세 <b>${found.length.toLocaleString()}건</b>`
    : "조건에 맞는 거래가 없습니다. 보증금 상한을 올리거나 면적을 낮춰 보세요.";

  renderMap(found);

  $("regions").innerHTML = rows
    .map(
      (r, i) => `<li><button type="button" class="card region" data-region="${esc(r.name)}">
        <span class="name">${i + 1}. ${esc(r.name)}</span><span class="count">${r.count.toLocaleString()}건 ›</span>
        <span class="sub">중간 ${won(r.median)} · 이 지역 전세의 ${Math.round(r.ratio * 100)}%가 조건에 맞음</span>
      </button></li>`,
    )
    .join("");
}

/* ---------- 지도 ---------- */
// 구의 대략적인 중심(위도, 경도)
const GU_CENTER = {
  강남구: [37.496, 127.063], 강동구: [37.55, 127.147], 강북구: [37.64, 127.025], 강서구: [37.558, 126.835],
  관악구: [37.475, 126.95], 광진구: [37.546, 127.085], 구로구: [37.495, 126.858], 금천구: [37.46, 126.901],
  노원구: [37.655, 127.075], 도봉구: [37.666, 127.038], 동대문구: [37.582, 127.055], 동작구: [37.499, 126.951],
  마포구: [37.56, 126.91], 서대문구: [37.578, 126.939], 서초구: [37.485, 127.02], 성동구: [37.552, 127.041],
  성북구: [37.603, 127.018], 송파구: [37.505, 127.115], 양천구: [37.524, 126.856], 영등포구: [37.52, 126.91],
  용산구: [37.532, 126.98], 은평구: [37.616, 126.923], 종로구: [37.585, 126.978], 중구: [37.561, 126.996],
  중랑구: [37.598, 127.092],
};
let map, markers;
const brandColor = () => getComputedStyle(document.documentElement).getPropertyValue("--bg-brand").trim(); // #0066FF

function openRegion(level, name) {
  state.region = { label: name, test: (c) => (level === "gu" ? c.gu : `${c.gu} ${c.dong}`) === name };
  state.shown = PAGE;
  render();
  window.scrollTo(0, 0);
}

function renderMap(found) {
  // 지도 라이브러리를 불러오지 못하면 순위표만 보여줍니다.
  if (!window.L) {
    $("map").hidden = $("mapNote").hidden = true;
    return;
  }
  if (!map) {
    map = L.map("map", { scrollWheelZoom: false }).fitBounds([[37.45, 126.82], [37.68, 127.16]]);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    markers = L.layerGroup().addTo(map);
  }
  map.invalidateSize();
  markers.clearLayers();
  const groups = [...groupBy(found, (d) => d.c.gu)].sort((a, b) => b[1].length - a[1].length);
  const top = groups.length ? groups[0][1].length : 1;
  for (const [gu, list] of groups) {
    const share = Math.sqrt(list.length / top);
    L.circleMarker(GU_CENTER[gu], { radius: 8 + 18 * share, color: brandColor(), weight: 1, fillOpacity: 0.2 + 0.6 * share })
      .bindTooltip(`${gu.length > 2 ? gu.slice(0, -1) : gu}<br>${list.length.toLocaleString()}`, {
        permanent: true, direction: "center", className: "gu-label",
      })
      .on("click", () => openRegion("gu", gu))
      .addTo(markers);
  }
}

/* ---------- 단지 목록 ---------- */
function complexCard(c, s, extra = "", bottom = "") {
  // 누를 때만 단지 이름이 네이버 지도로 전달됩니다.
  const mapUrl = `https://map.naver.com/p/search/${encodeURIComponent(`${c.gu} ${c.dong} ${c.name}`)}`;
  const on = saved.has(c.key);
  const body = s
    ? `<div class="price">중간 ${won(s.median)}</div>
       <div class="sub">최저 ${won(s.min)} · 최고 ${won(s.max)}</div>
       <div class="sub">${s.count}건 · ${s.area} · ${s.floor} · 최근 계약 ${day(s.latest)}</div>`
    : `<div class="sub">지금 조건에 맞는 거래가 없습니다.</div>`;
  const rental = c.name.includes("임대") ? `<div class="notice">이름에 '임대'가 있는 단지입니다. 입주 자격을 먼저 확인하세요.</div>` : "";
  return `<li class="card">
    <div class="head">
      <label>${extra}<span><span class="name">${esc(c.name)}</span><br><span class="sub">${esc(c.gu)} ${esc(c.dong)}</span></span></label>
      <button type="button" data-save="${esc(c.key)}" class="${on ? "on" : ""}" aria-pressed="${on}">${on ? "★ 저장됨" : "☆ 저장"}</button>
    </div>${body}${rental}
    <a class="maplink" href="${mapUrl}" target="_blank" rel="noopener noreferrer">지도에서 보기 ↗</a>${bottom}</li>`;
}

function renderDetail() {
  const { label: title, test } = state.region;
  const rows = [...groupBy(matching().filter((d) => test(d.c)), (d) => d.c)].map(([c, list]) => ({ c, s: stats(list) }));
  const sort = $("complexSort").value;
  rows.sort((a, b) => (sort === "median" ? a.s.median - b.s.median : b.s[sort] - a.s[sort]) || b.s.count - a.s.count);

  $("detailTitle").textContent = `${title} · 단지 ${rows.length.toLocaleString()}곳`;
  $("complexes").innerHTML = rows.slice(0, state.shown).map((r) => complexCard(r.c, r.s)).join("");
  $("more").hidden = rows.length <= state.shown;
}

/* ---------- 관심 단지 ---------- */
function renderSaved() {
  const found = groupBy(deals.filter((d) => saved.has(d.c.key) && fitsArea(d) && fitsPrice(d)), (d) => d.c.key);
  const items = [...saved].map((key) => ({ c: byKey.get(key), s: found.has(key) ? stats(found.get(key)) : null }));

  $("savedList").innerHTML = items.length
    ? items
        .map(({ c, s }) =>
          complexCard(
            c,
            s,
            `<input type="checkbox" data-compare="${esc(c.key)}" ${state.compare.has(c.key) ? "checked" : ""}>`,
            commuteInputs(c.key),
          ),
        )
        .join("")
    : `<li class="card muted">아직 저장한 단지가 없습니다. 단지 목록에서 ☆ 저장을 눌러 주세요.</li>`;
  $("share").disabled = !saved.size;
  $("shareUrl").hidden = true;
  renderCompare(items);
}

function renderCompare(items) {
  const picked = items.filter((x) => state.compare.has(x.c.key));
  if (picked.length < 2) {
    $("compare").innerHTML = "";
    return;
  }
  const rows = [
    ["위치", (x) => esc(`${x.c.gu} ${x.c.dong}`)],
    ...[0, 1].map((i) => [`${esc(workName(i))}까지`, (x) => minutes(x.c.key, i) && `${minutes(x.c.key, i)}분`]),
    ["중간 보증금", (x) => x.s && won(x.s.median)],
    ["최저~최고", (x) => x.s && `${won(x.s.min)} ~ ${won(x.s.max)}`],
    ["거래 건수", (x) => x.s && `${x.s.count}건`],
    ["면적", (x) => x.s && x.s.area],
    ["층", (x) => x.s && x.s.floor],
    ["최근 계약", (x) => x.s && day(x.s.latest)],
  ];
  $("compare").innerHTML = `<table>
    <tr><th>단지</th>${picked.map((x) => `<th>${esc(x.c.name)}</th>`).join("")}</tr>
    ${rows.map(([name, value]) => `<tr><th>${name}</th>${picked.map((x) => `<td>${value(x) || "-"}</td>`).join("")}</tr>`).join("")}
  </table>`;
}

function refreshCompare() {
  const found = groupBy(deals.filter((d) => saved.has(d.c.key) && fitsArea(d) && fitsPrice(d)), (d) => d.c.key);
  renderCompare([...saved].map((key) => ({ c: byKey.get(key), s: found.has(key) ? stats(found.get(key)) : null })));
}

/* ---------- 화면 전환 ---------- */
function render() {
  renderChips();
  $("ranking").hidden = !!state.region;
  $("detail").hidden = !state.region;
  if (!$("saved").hidden) renderSaved();
  else if (state.region) renderDetail();
  else renderRanking();
}

function setPressed(button, on) {
  button.classList.toggle("on", on);
  button.setAttribute("aria-pressed", on);
}

function showTab(tab) {
  $("search").hidden = tab !== "search";
  $("saved").hidden = tab !== "saved";
  document.querySelectorAll("[data-tab]").forEach((b) => setPressed(b, b.dataset.tab === tab));
  // 보증금·면적 조건은 두 화면에서 함께 씁니다.
  const filters = document.querySelector(".filters");
  if (tab === "saved") $("saved").prepend(filters);
  else $("search").prepend(filters);
  $("guBox").hidden = tab === "saved";
  render();
}

function resetList() {
  state.region = null;
  state.shown = PAGE;
}

/* ---------- 이벤트 ---------- */
document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const { tab, level, region, save, value } = button.dataset;

  if (tab) return showTab(tab);
  if (level) {
    state.level = level;
    document.querySelectorAll("[data-level]").forEach((b) => setPressed(b, b === button));
  } else if (region) {
    return openRegion(state.level, region);
  } else if (save) {
    toggleSaved(save);
  } else if (value) {
    const set = button.closest("#guChips") ? state.gus : state.dongs;
    set.has(value) ? set.delete(value) : set.add(value);
    // 선택이 풀린 구에 속한 동은 함께 지웁니다.
    state.dongs.forEach((d) => state.gus.has(d.split(" ")[0]) || state.dongs.delete(d));
    resetList();
  } else if (button.id === "back") {
    resetList();
  } else if (button.id === "more") {
    state.shown += PAGE;
  } else if (button.id === "share") {
    return share();
  }
  render();
});

async function share() {
  const url = `${location.origin}${location.pathname}#s=${encodeURIComponent(JSON.stringify([...saved]))}`;
  try {
    await navigator.clipboard.writeText(url);
    toast("링크를 복사했습니다.");
  } catch {
    $("shareUrl").value = url;
    $("shareUrl").hidden = false;
    $("shareUrl").select();
    toast("아래 링크를 길게 눌러 복사해 주세요.");
  }
}

document.addEventListener("change", (event) => {
  const el = event.target;
  // 입력 중인 칸이 사라지지 않도록 비교표만 다시 그립니다.
  if (el.dataset.commute || el.dataset.work) {
    if (el.dataset.work) {
      const i = Number(el.dataset.work);
      workNames[i] = el.value.trim();
      writeStore("workNames", workNames);
      document.querySelectorAll(`[data-work-label="${i}"]`).forEach((n) => (n.textContent = workName(i)));
    } else {
      const value = Math.round(Number(el.value));
      (commute[el.dataset.commute] ||= [0, 0])[el.dataset.i] = value > 0 ? value : 0;
      writeStore("commute", commute);
    }
    return refreshCompare();
  }
  if (el.dataset.compare) {
    if (!el.checked) state.compare.delete(el.dataset.compare);
    else if (state.compare.size < 4) state.compare.add(el.dataset.compare);
    else toast("비교는 4곳까지 할 수 있습니다.");
  } else if (el.id === "maxDeposit" || el.id === "minArea") {
    state[el.id] = Number(el.value);
    state.shown = PAGE;
  }
  render();
});

window.addEventListener("hashchange", importShared);

/* ---------- 시작 ---------- */
for (let v = 10000; v <= 50000; v += 5000) {
  $("maxDeposit").add(new Option(`${won(v)} 원 이하`, v, v === state.maxDeposit, v === state.maxDeposit));
}
$("period").textContent = `${day(DATA.from)} ~ ${day(DATA.to)} 전세 계약 기록`;
$("savedCount").textContent = saved.size;
document.querySelectorAll("[data-work]").forEach((el) => (el.value = workNames[el.dataset.work]));
render();
importShared();
