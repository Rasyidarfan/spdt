/*
 * Monitoring Entry SPDT (halaman ekstensi, pengganti "Rekap entry" di popup).
 *
 * Data diambil langsung dari tab SPDT lewat rekap-bridge.js (satu record per
 * sampel: status C/E/B, akun pengentry, tanggal). Snapshot terakhir disimpan
 * di chrome.storage.local (kunci "verifSpdt", nama lama dipertahankan agar
 * snapshot yang sudah ada tetap terpakai), jadi halaman langsung tampil saat
 * dibuka ulang. Rekap desa <-> operator: siapa mengentry di desa mana.
 *
 * Tersimpan juga: target dokumen per kabupaten ("monTarget") dan nama operator
 * per akun ("monAlias") untuk menggabungkan akun yang dipakai orang yang sama.
 */
(function () {
  "use strict";

  var RK = window.SPDTRekap;
  var $ = function (id) { return document.getElementById(id); };
  var KNOWN = { "9702": "JAYAWIJAYA", "9705": "MAMBERAMO TENGAH", "9706": "YALIMO" };
  var DEF_TARGET = { "9702": 918, "9705": 704, "9706": 447 };

  var spdt = null;   // { recs, userMap, kabName, codes, kd, at }
  var target = {};   // kode kab -> target dokumen
  var alias = {};    // username -> nama operator
  var rdSort = "desa"; // urutan rekap desa: "desa" | "op" (satu baris per operator per desa)

  // ---------- util ----------
  var BLN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  var BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  var HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  var HARI_P = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  var fmt = function (n) { return (n || 0).toLocaleString("id-ID"); };
  var pct = function (v, t) { return t ? v / t * 100 : 0; };
  var pf = function (p) { return p.toFixed(1).replace(".", ",") + "%"; };
  var f1 = function (n) { return n.toFixed(1).replace(".", ","); };
  var tc = function (s) { return String(s || "").toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); }); };
  var norm = function (s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); };
  var dt = function (s) { return new Date(s + "T00:00:00Z"); };
  var dlab = function (s) { var d = dt(s); return d.getUTCDate() + " " + BLN[d.getUTCMonth()]; };
  var hari = function (s) { return HARI[dt(s).getUTCDay()]; };
  var full = function (s) { var d = dt(s); return HARI_P[d.getUTCDay()] + ", " + d.getUTCDate() + " " + BULAN[d.getUTCMonth()] + " " + d.getUTCFullYear(); };
  var addD = function (s, n) { var x = dt(s); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var isWE = function (s) { var g = dt(s).getUTCDay(); return g === 0 || g === 6; };
  function dateWIT(ts) { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jayapura" }).format(new Date(ts)); }
  function timeWIT(ts) { return new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jayapura", hour: "2-digit", minute: "2-digit" }).format(new Date(ts)); }
  function range(a, b) { var out = []; for (var d = a; d <= b; d = addD(d, 1)) out.push(d); return out; }
  function msg(id, t, cls) { var e = $(id); e.textContent = t || ""; e.className = "msg" + (cls ? " " + cls : ""); }
  function kabName(code) { return (spdt && spdt.kabName && spdt.kabName[code]) || KNOWN[code] || code; }
  var kodeFmt = function (k) { return k ? k.slice(0, 4) + " " + k.slice(4, 7) + " " + k.slice(7) : ""; };

  // ---------- data ----------
  // R: satu baris per sampel {kab, st: "Selesai"|"Error"|"Belum", op, user, d, desa, nmDesa}
  //   desa = kode desa 10 digit (kab + kec + desa), "" bila sampel tanpa kode desa
  function rows() {
    var um = spdt.userMap || {};
    return spdt.recs.map(function (r) {
      var st = r.status === "C" ? "Selesai" : r.status === "E" ? "Error" : "Belum";
      var desa = r.kd_kec && r.kd_desa ? r.code + r.kd_kec + r.kd_desa : "";
      var base = { kab: r.code, st: st, op: null, user: null, d: null, desa: desa, nmDesa: r.nama_desa || "" };
      if (st === "Belum") return base;
      var u = um[r.uid] || {}, un = u.username || ("ID " + r.uid);
      base.op = (alias[un] || "").trim() || (u.nama || "").trim() || un;
      base.user = un; base.d = r.tanggal || null;
      return base;
    });
  }
  function cnt(a) {
    var c = 0, e = 0, b = 0;
    a.forEach(function (x) { if (x.st === "Selesai") c++; else if (x.st === "Error") e++; else b++; });
    return { t: a.length, c: c, e: e, b: b };
  }

  // ---------- render ----------
  function bar(s, name, withB) {
    var seg = [["c", "Selesai", s.c], ["e", "Error", s.e]];
    if (withB) { seg.push(["b", "Belum entry", s.b]); if (s.f) seg.push(["f", "Buffer", s.f]); }
    var T = withB ? s.t + (s.f || 0) : s.c + s.e;
    return '<div class="bar">' + seg.map(function (x) {
      var v = x[2]; if (!v) return "";
      var p = pct(v, T);
      return '<div class="seg ' + x[0] + '" style="width:' + p + '%" data-t="<b>' + esc(name) + "</b><br>" + x[1] + ": " + fmt(v) + " (" + pf(p) + ')">' +
        (p >= 8 ? (withB ? Math.round(p) + "%" : v) : "") + "</div>";
    }).join("") + "</div>";
  }

  function render() {
    if (!spdt || !spdt.recs || !spdt.recs.length) { $("dash").classList.add("hide"); $("empty").classList.remove("hide"); return; }
    $("dash").classList.remove("hide"); $("empty").classList.add("hide");

    var KABS = (spdt.codes || []).slice();
    var R = rows();
    var all = cnt(R), done = R.filter(function (x) { return x.st !== "Belum" && x.d; });
    var PARTIAL = dateWIT(spdt.at || Date.now()); // hari pengambilan data: masih berjalan
    var TG = {}; KABS.forEach(function (k) { TG[k] = +target[k] || 0; });
    var TT = KABS.reduce(function (z, k) { return z + TG[k]; }, 0);
    var ent = all.c + all.e;

    $("sub").textContent = "Progres entry SPDT " + KABS.map(function (k) { return tc(kabName(k)); }).join(", ") +
      ". Data SPDT diambil " + full(PARTIAL) + " pukul " + timeWIT(spdt.at || Date.now()) + " WIT (kuesioner " + (spdt.kd || "08") + "). Target dokumen: " +
      KABS.map(function (k) { return tc(kabName(k)) + " " + fmt(TG[k]); }).join(", ") + ".";

    // hari: dari entry pertama s.d. hari pengambilan data
    var ds = done.map(function (x) { return x.d; }).sort();
    var days = ds.length ? range(ds[0], ds[ds.length - 1] > PARTIAL ? ds[ds.length - 1] : PARTIAL) : [];
    var opsN = new Set(done.map(function (x) { return x.op; })).size;

    // KPI
    $("kpi").innerHTML = [
      ["Target dokumen", fmt(TT), KABS.length + " kabupaten"],
      ["Sampel di sistem", fmt(all.t), TT - all.t >= 0 ? "buffer " + fmt(TT - all.t) : fmt(all.t - TT) + " di atas target"],
      ["Selesai (clean)", fmt(all.c), TT ? pf(pct(all.c, TT)) + " dari target" : ""],
      ["Error", fmt(all.e), TT ? pf(pct(all.e, TT)) : ""],
      ["Sisa entry", fmt(Math.max(0, TT - ent)), "target dikurangi sudah dientry"],
      ["Operator aktif", fmt(opsN), ""],
    ].map(function (x) { return '<div class="k"><span>' + x[0] + "</span><b>" + x[1] + "</b><i>" + x[2] + "</i></div>"; }).join("");

    // progres per kabupaten
    $("kabsub").textContent = fmt(ent) + " dari " + fmt(TT) + " dokumen target sudah dientry (" + pf(pct(ent, TT)) + ")";
    var notes = [];
    var ta = Object.assign({}, all, { f: KABS.reduce(function (z, k) { return z + Math.max(0, TG[k] - R.filter(function (x) { return x.kab === k; }).length); }, 0) });
    var h = '<div class="row"><div class="lbl"><b>Total</b></div>' + bar(ta, "Total", true) + '<div class="tot">' + fmt(ent) + " / " + fmt(Math.max(TT, all.t)) + "</div></div>";
    KABS.forEach(function (k) {
      var s = cnt(R.filter(function (x) { return x.kab === k; }));
      var f = TG[k] - s.t; s.f = Math.max(0, f);
      if (f < 0) notes.push(tc(kabName(k)) + ": sampel di sistem (" + fmt(s.t) + ") melebihi target (" + fmt(TG[k]) + ") sebanyak " + fmt(-f) + " dokumen, jadi buffer 0.");
      h += '<div class="row"><div class="lbl">' + esc(tc(kabName(k))) + "<small> · target " + fmt(TG[k]) + "</small></div>" + bar(s, tc(kabName(k)), true) +
        '<div class="tot">' + fmt(s.c + s.e) + " / " + fmt(Math.max(TG[k], s.t)) + "</div></div>";
    });
    $("kab").innerHTML = h;
    $("kabnote").textContent = ["Buffer = target dokumen dikurangi sampel yang sudah ada di sistem entry."].concat(notes).join(" ");

    forecast(KABS, TG, TT, done, days, PARTIAL);

    // filter kabupaten grafik harian
    var fk = $("fk"), cur = fk.value;
    fk.innerHTML = '<option value="">Semua</option>' + KABS.map(function (k) { return '<option value="' + k + '"' + (k === cur ? " selected" : "") + ">" + esc(tc(kabName(k))) + "</option>"; }).join("");
    fk.onchange = function () { daily(done, days, PARTIAL); };
    daily(done, days, PARTIAL);

    var ops = operators(KABS, done);
    heatmap(ops, done, days);
    rekapDesa(KABS, R);
    aliasTable();
  }

  function forecast(KABS, TG, TT, done, days, PARTIAL) {
    var el = $("fc");
    if (!days.length) { el.innerHTML = '<div class="note">Belum ada dokumen yang dientry.</div>'; $("fcsub").textContent = ""; return; }
    var fullDays = days.filter(function (d) { return d < PARTIAL; });
    var L5 = fullDays.slice(-5), last = PARTIAL;
    var nDays = L5.length || 1;
    var calc = function (k, tg) {
      var A = done.filter(function (x) { return !k || x.kab === k; });
      var e = A.length, c = A.filter(function (x) { return x.st === "Selesai"; }).length;
      var r5 = A.filter(function (x) { return L5.indexOf(x.d) !== -1; }).length / nDays;
      var rc = A.filter(function (x) { return L5.indexOf(x.d) !== -1 && x.st === "Selesai"; }).length / nDays;
      var sisa = Math.max(0, tg - e), sisaC = Math.max(0, tg - c);
      return { e: e, c: c, r5: r5, rc: rc, sisa: sisa, sisaC: sisaC, n: r5 ? Math.ceil(sisa / r5) : null, nc: rc ? Math.ceil(sisaC / rc) : null };
    };
    var T = calc(null, TT);
    $("fcsub").textContent = L5.length
      ? "rata-rata " + L5.length + " hari terakhir (" + dlab(L5[0]) + " sampai " + dlab(L5[L5.length - 1]) + "), termasuk Sabtu dan Minggu. " + dlab(PARTIAL) + " belum dihitung ke rata-rata karena hari masih berjalan"
      : "belum ada hari penuh untuk dihitung";
    var done0 = T.sisa === 0;
    var h = '<div class="kpi" style="margin-bottom:12px">' +
      '<div class="k"><span>Rata-rata entry per hari</span><b>' + f1(T.r5) + "</b><i>dokumen (selesai + error)</i></div>" +
      '<div class="k"><span>Sisa dokumen</span><b>' + fmt(T.sisa) + "</b><i>" + fmt(TT) + " dikurangi " + fmt(T.e) + " sudah dientry</i></div>" +
      '<div class="k"><span>Perkiraan waktu</span><b>' + (done0 ? "0 hari" : T.n != null ? T.n + " hari" : "-") + "</b><i>dihitung mulai " + dlab(addD(last, 1)) + "</i></div>" +
      '<div class="k" style="border-color:#2F6FDB"><span>Perkiraan selesai</span><b style="color:#2F6FDB">' +
        (done0 ? "Selesai" : T.n != null ? dlab(addD(last, T.n)) : "-") + "</b><i>" + (!done0 && T.n != null ? full(addD(last, T.n)) : done0 ? "target tercapai" : "belum ada entry di hari penuh terakhir") + "</i></div></div>";
    // per kabupaten
    h += '<div class="hm" style="margin-bottom:8px"><table><tr><th>Kabupaten</th><th>Target</th><th>Sudah dientry</th><th>Sisa</th><th>Rata-rata/hari</th><th>Perkiraan selesai</th></tr>' +
      KABS.map(function (k) {
        var x = calc(k, TG[k]);
        var est = x.sisa === 0 ? "selesai" : x.n != null ? dlab(addD(last, x.n)) + " (" + x.n + " hari)" : "-";
        return "<tr><td>" + esc(tc(kabName(k))) + "</td><td>" + fmt(TG[k]) + "</td><td>" + fmt(x.e) + "</td><td>" + fmt(x.sisa) + "</td><td>" + f1(x.r5) + "</td><td>" + est + "</td></tr>";
      }).join("") + "</table></div>";
    h += '<div class="note" style="margin-top:4px">Hari dihitung mulai sehari setelah tanggal berjalan (' + dlab(last) + "), dengan anggapan kecepatan entry tetap sama setiap hari kalender. " +
      "Jika dokumen error dihitung belum selesai, sisa " + fmt(T.sisaC) + " dokumen dengan rata-rata clean " + f1(T.rc) + "/hari, perkiraan selesai " +
      (T.sisaC === 0 ? "sudah tercapai" : T.nc != null ? full(addD(last, T.nc)) + " (" + T.nc + " hari)" : "-") + ".</div>";
    el.innerHTML = h;
  }

  function nice(m) {
    var p = Math.pow(10, Math.floor(Math.log10(m / 4)));
    var s = [1, 2, 2.5, 5, 10].find(function (s) { return s * p * 4 >= m; }) * p;
    return [s, Math.ceil(m / s) * s];
  }

  function daily(done, days, PARTIAL) {
    var el = $("day");
    if (!days.length) { el.innerHTML = '<div class="note">Belum ada dokumen yang dientry.</div>'; $("daysub").textContent = ""; return; }
    var kf = $("fk").value;
    $("dayinfo").textContent = "Kabupaten: " + (kf ? tc(kabName(kf)) : "Semua");
    var D = done.filter(function (x) { return !kf || x.kab === kf; });
    var v = days.map(function (d) {
      var a = D.filter(function (x) { return x.d === d; });
      return { d: d, c: a.filter(function (x) { return x.st === "Selesai"; }).length, e: a.filter(function (x) { return x.st === "Error"; }).length };
    });
    var cum = 0; v.forEach(function (x) { cum += x.c + x.e; x.cum = cum; });
    var W = 1000, H = 320, L = 40, Rr = 50, T = 20, B = 44, pw = W - L - Rr, ph = H - T - B;
    var mx = Math.max.apply(null, [5].concat(v.map(function (x) { return x.c + x.e; }))), cm = Math.max(5, cum);
    var a = nice(mx), ys = a[0], ym = a[1], b = nice(cm), cs = b[0], cmx = b[1];
    var bw = pw / v.length, y = function (n) { return T + ph - n / ym * ph; }, yc = function (n) { return T + ph - n / cmx * ph; };
    var showLbl = bw >= 22; // label tanggal per batang kalau muat
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" style="display:block">';
    for (var i = 0; i <= ym + 1e-9; i += ys) s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + y(i) + '" y2="' + y(i) + '" stroke="#eef0f3"/><text x="' + (L - 6) + '" y="' + (y(i) + 4) + '" font-size="11" fill="#6b7280" text-anchor="end">' + +i.toFixed(2) + "</text>";
    for (var j = 0; j <= cmx + 1e-9; j += cs) s += '<text x="' + (W - Rr + 6) + '" y="' + (yc(j) + 4) + '" font-size="11" fill="#2F6FDB">' + +j.toFixed(2) + "</text>";
    v.forEach(function (x, i) {
      var cx = L + i * bw, w = Math.min(46, bw * 0.7), x0 = cx + (bw - w) / 2;
      var t = "<b>" + hari(x.d) + ", " + dlab(x.d) + "</b><br>Selesai: " + x.c + "<br>Error: " + x.e + "<br>Total: " + (x.c + x.e) + "<br>Kumulatif: " + x.cum;
      s += '<rect x="' + cx + '" y="' + T + '" width="' + bw + '" height="' + ph + '" fill="transparent" data-t="' + t + '"/>';
      if (x.c) s += '<rect x="' + x0 + '" y="' + y(x.c) + '" width="' + w + '" height="' + (ph - (y(x.c) - T)) + '" fill="#2E9E4F" rx="2" data-t="' + t + '"/>';
      if (x.e) s += '<rect x="' + x0 + '" y="' + y(x.c + x.e) + '" width="' + w + '" height="' + (y(x.c) - y(x.c + x.e)) + '" fill="#D93636" rx="2" data-t="' + t + '"/>';
      if (x.c + x.e && showLbl) s += '<text x="' + (cx + bw / 2) + '" y="' + (y(x.c + x.e) - 5) + '" font-size="11" font-weight="600" text-anchor="middle" fill="#1d2330">' + (x.c + x.e) + "</text>";
      if (x.d === PARTIAL) s += '<text x="' + (cx + bw / 2) + '" y="' + (y(x.c + x.e) - 18) + '" font-size="10" text-anchor="middle" fill="#6b7280">berjalan</text>';
      if (showLbl || i % Math.ceil(22 / bw) === 0)
        s += '<text x="' + (cx + bw / 2) + '" y="' + (H - B + 16) + '" font-size="11" text-anchor="middle" fill="' + (isWE(x.d) ? "#D93636" : "#1d2330") + '">' + dlab(x.d) + "</text>" +
          '<text x="' + (cx + bw / 2) + '" y="' + (H - B + 30) + '" font-size="10" text-anchor="middle" fill="#6b7280">' + hari(x.d) + "</text>";
    });
    s += '<polyline fill="none" stroke="#2F6FDB" stroke-width="2.5" points="' + v.map(function (x, i) { return (L + i * bw + bw / 2) + "," + yc(x.cum); }).join(" ") + '"/>';
    v.forEach(function (x, i) { s += '<circle cx="' + (L + i * bw + bw / 2) + '" cy="' + yc(x.cum) + '" r="3.5" fill="#fff" stroke="#2F6FDB" stroke-width="2"/>'; });
    s += '<text x="' + L + '" y="12" font-size="11" fill="#6b7280">Dokumen per hari</text><text x="' + (W - Rr + 46) + '" y="12" font-size="11" fill="#2F6FDB" text-anchor="end">Kumulatif</text></svg>';
    el.innerHTML = s;
    var act = v.filter(function (x) { return x.c + x.e; }).length;
    $("daysub").textContent = act + " hari aktif · rata-rata " + f1(cum / Math.max(1, act)) + " dokumen per hari aktif";
  }

  function operators(KABS, done) {
    var by = {};
    done.forEach(function (x) {
      var k = norm(x.op) || x.op;
      var o = by[k] || (by[k] = { o: x.op, a: [], c: 0, e: 0, acc: {} });
      o.a.push(x); if (x.st === "Selesai") o.c++; else o.e++;
      o.acc[x.user] = 1;
    });
    var ops = Object.keys(by).map(function (k) { var o = by[k]; o.acc = Object.keys(o.acc); return o; })
      .sort(function (p, q) { return (q.c + q.e) - (p.c + p.e) || q.c - p.c; });
    var mxo = Math.max.apply(null, [1].concat(ops.map(function (x) { return x.c + x.e; })));
    $("opsub").textContent = ops.length + " operator · panjang bar sebanding jumlah dokumen";
    $("ops").innerHTML = ops.length ? ops.map(function (x) {
      var kb = KABS.map(function (k) { var n = x.a.filter(function (y) { return y.kab === k; }).length; return n ? esc(tc(kabName(k))) + ": " + n : ""; }).filter(Boolean).join("<br>");
      var t = "<b>" + esc(x.o) + "</b><br>Selesai: " + x.c + " · Error: " + x.e + " (" + pf(pct(x.e, x.c + x.e)) + " error)<br>" + kb + "<br><span style='opacity:.7'>" + esc(x.acc.join(", ")) + "</span>";
      var w = pct(x.c + x.e, mxo);
      return '<div class="row"><div class="lbl" title="' + esc(x.acc.join(", ")) + '">' + esc(x.o) + '</div><div style="width:' + w + '%" data-t="' + esc(t) + '"><div class="bar">' +
        (x.c ? '<div class="seg c" style="width:' + pct(x.c, x.c + x.e) + '%" data-t="' + esc(t) + '">' + x.c + "</div>" : "") +
        (x.e ? '<div class="seg e" style="width:' + pct(x.e, x.c + x.e) + '%" data-t="' + esc(t) + '">' + (pct(x.e, x.c + x.e) >= 12 ? x.e : "") + "</div>" : "") +
        '</div></div><div class="tot">' + (x.c + x.e) + " dok</div></div>";
    }).join("") : '<div class="note">Belum ada dokumen yang dientry.</div>';
    return ops;
  }

  function heatmap(ops, done, days) {
    if (!days.length || !ops.length) { $("hm").innerHTML = '<div class="note">Belum ada dokumen yang dientry.</div>'; return; }
    var mxc = 1;
    ops.forEach(function (x) { days.forEach(function (d) { var n = x.a.filter(function (y) { return y.d === d; }).length; if (n > mxc) mxc = n; }); });
    var t = "<table><thead><tr><th>Operator</th>" + days.map(function (d) { return "<th>" + dlab(d) + '<br><span style="font-weight:400">' + hari(d) + "</span></th>"; }).join("") + "<th>Total</th></tr></thead>";
    ops.forEach(function (x) {
      t += "<tr><td>" + esc(x.o) + "</td>" + days.map(function (d) {
        var a = x.a.filter(function (y) { return y.d === d; }), n = a.length;
        if (!n) return '<td class="z">·</td>';
        var e = a.filter(function (y) { return y.st === "Error"; }).length, al = 0.15 + 0.85 * n / mxc;
        return '<td style="background:rgba(46,158,79,' + al.toFixed(2) + ");color:" + (al > 0.55 ? "#fff" : "#1d2330") + '" data-t="<b>' + esc(esc(x.o)) + "</b><br>" + hari(d) + ", " + dlab(d) + "<br>Selesai: " + (n - e) + " · Error: " + e + '">' + n +
          (e ? '<sup style="color:' + (al > 0.55 ? "#ffd6d6" : "#D93636") + '">' + e + "</sup>" : "") + "</td>";
      }).join("") + "<td><b>" + (x.c + x.e) + "</b></td></tr>";
    });
    t += '<tr class="tt"><td>Total</td>' + days.map(function (d) { var n = done.filter(function (x) { return x.d === d; }).length; return "<td>" + (n || "·") + "</td>"; }).join("") + "<td>" + done.length + "</td></tr></table>";
    $("hm").innerHTML = t + '<div class="note" style="margin-top:6px">Angka kecil merah = jumlah dokumen error pada hari itu. Warna makin gelap = makin banyak dokumen.</div>';
  }

  // ---------- rekap desa <-> operator ----------
  var rdLast = null; // data untuk unduhan .xls
  function rekapDesa(KABS, R) {
    var desa = {}, noKode = 0;
    R.forEach(function (x) {
      if (!x.desa) { noKode++; return; }
      var d = desa[x.desa] || (desa[x.desa] = { kode: x.desa, kab: x.kab, nama: x.nmDesa, t: 0, c: 0, e: 0, b: 0, ops: {} });
      d.t++; if (!d.nama && x.nmDesa) d.nama = x.nmDesa;
      if (x.st === "Selesai") d.c++; else if (x.st === "Error") d.e++; else d.b++;
      if (x.op) { var o = d.ops[x.op] || (d.ops[x.op] = { c: 0, e: 0 }); if (x.st === "Selesai") o.c++; else o.e++; }
    });
    var D = Object.keys(desa).map(function (k) { return desa[k]; });
    var byOp = {};
    D.forEach(function (d) {
      Object.keys(d.ops).forEach(function (o) {
        var key = norm(o) || o;
        var p = byOp[key] || (byOp[key] = { o: o, c: 0, e: 0, desa: [] });
        p.c += d.ops[o].c; p.e += d.ops[o].e; p.desa.push({ d: d, n: d.ops[o].c + d.ops[o].e, e: d.ops[o].e });
      });
    });
    var O = Object.keys(byOp).map(function (k) { return byOp[k]; });
    rdLast = { D: D, O: O };

    var opsTxt = function (d, html) {
      return Object.keys(d.ops).sort(function (a, b) { return (d.ops[b].c + d.ops[b].e) - (d.ops[a].c + d.ops[a].e); }).map(function (o) {
        var v = d.ops[o], n = v.c + v.e;
        return html ? esc(o) + " <b>" + n + "</b>" + (v.e ? '<sup style="color:#D93636">' + v.e + "</sup>" : "") : o + " " + n + (v.e ? " (" + v.e + " error)" : "");
      }).join(html ? ", " : "; ");
    };
    var kabSel = $("rdk"), cur = kabSel.value;
    kabSel.innerHTML = '<option value="">Semua</option>' + KABS.map(function (k) { return '<option value="' + k + '"' + (k === cur ? " selected" : "") + ">" + esc(tc(kabName(k))) + "</option>"; }).join("");
    var nDesaEntry = D.filter(function (d) { return d.c + d.e; }).length;
    $("rdsub").textContent = fmt(D.length) + " desa (" + fmt(nDesaEntry) + " sudah ada entry) · " + fmt(O.length) + " operator";
    $("rdnote").textContent = (noKode ? fmt(noKode) + " sampel tanpa kode desa tidak ikut direkap. " : "") +
      "Angka kecil merah = dokumen error. Urut operator: satu baris per operator per desa; dokumen operator lain di desa yang sama digabung di kolom \"Operator lain\" (arahkan kursor untuk melihat namanya). Operator mengikuti \"Nama operator per akun\" di atas.";

    var draw = function () {
      var kf = kabSel.value, q = norm($("rdq").value), stF = $("rdst").value;
      var selTxt = function (id) { var e = $(id); return e.options[e.selectedIndex] ? e.options[e.selectedIndex].text : ""; };
      $("rdinfo").textContent = "Urut: " + selTxt("rdsort") + " · Kabupaten: " + selTxt("rdk") + " · Tampilkan: " + selTxt("rdst") +
        ($("rdq").value.trim() ? " · Cari: \u201c" + $("rdq").value.trim() + "\u201d" : "");
      var h;
      if (rdSort === "desa") {
        var A = D.filter(function (d) {
          if (kf && d.kab !== kf) return false;
          if (stF === "belum" && !d.b) return false;
          if (stF === "tanpa" && (d.c + d.e)) return false;
          if (stF === "error" && !d.e) return false;
          if (q && norm(d.nama).indexOf(q) === -1 && d.kode.indexOf(q) === -1 && !Object.keys(d.ops).some(function (o) { return norm(o).indexOf(q) !== -1; })) return false;
          return true;
        }).sort(function (a, b) { return a.kode.localeCompare(b.kode); });
        var sm = function (f) { return A.reduce(function (z, d) { return z + d[f]; }, 0); };
        h = '<table><thead><tr><th>Kode desa</th><th style="text-align:left">Desa</th><th>Kabupaten</th><th>Sampel</th><th>Clean</th><th>Error</th><th>Belum</th><th>Entry</th><th style="text-align:left">Operator (jumlah dokumen)</th></tr></thead>' +
          A.map(function (d) {
            var en = d.c + d.e, p = pct(en, d.t);
            return "<tr><td>" + kodeFmt(d.kode) + '</td><td style="text-align:left">' + esc(tc(d.nama)) + "</td><td>" + esc(tc(kabName(d.kab))) + "</td><td>" + d.t + "</td><td>" + (d.c || "·") +
              "</td><td" + (d.e ? ' style="color:#D93636;font-weight:700"' : "") + ">" + (d.e || "·") + "</td><td>" + (d.b || "·") +
              '</td><td><b style="color:' + (p >= 100 ? "#2E9E4F" : p > 0 ? "#b45309" : "#c9ccd2") + '">' + Math.round(p) + '%</b></td><td style="text-align:left;white-space:normal;min-width:240px">' + (opsTxt(d, true) || '<span style="color:#c9ccd2">·</span>') + "</td></tr>";
          }).join("") +
          '<tr class="tt"><td>Total</td><td style="text-align:left">' + fmt(A.length) + " desa</td><td></td><td>" + fmt(sm("t")) + "</td><td>" + fmt(sm("c")) + "</td><td>" + fmt(sm("e")) + "</td><td>" + fmt(sm("b")) + "</td><td>" + pf(pct(sm("c") + sm("e"), sm("t"))) + "</td><td></td></tr></table>";
      } else {
        // urut operator: desa dengan beberapa operator dipecah jadi satu baris per operator;
        // operator lain di desa yang sama digabung ke kolom "Operator lain"
        var rowsOp = [];
        D.forEach(function (d) {
          if (kf && d.kab !== kf) return;
          if (stF === "belum" && !d.b) return;
          if (stF === "tanpa" && (d.c + d.e)) return;
          var names = Object.keys(d.ops);
          var desaHit = !q || norm(d.nama).indexOf(q) !== -1 || d.kode.indexOf(q) !== -1;
          if (!names.length) { if (desaHit && stF !== "error") rowsOp.push({ o: null, d: d, n: 0, e: 0, lainN: 0, lainE: 0, lain: "" }); return; }
          names.forEach(function (o) {
            var v = d.ops[o];
            if (stF === "error" && !v.e) return;
            if (!desaHit && norm(o).indexOf(q) === -1) return;
            var others = names.filter(function (x) { return x !== o; }).sort(function (a, b) { return (d.ops[b].c + d.ops[b].e) - (d.ops[a].c + d.ops[a].e); });
            rowsOp.push({
              o: o, d: d, n: v.c + v.e, e: v.e,
              lainN: others.reduce(function (z, x) { return z + d.ops[x].c + d.ops[x].e; }, 0),
              lainE: others.reduce(function (z, x) { return z + d.ops[x].e; }, 0),
              lain: others.map(function (x) { return x + " " + (d.ops[x].c + d.ops[x].e); }).join(", "),
            });
          });
        });
        rowsOp.sort(function (a, b) {
          if (!a.o !== !b.o) return a.o ? -1 : 1; // desa tanpa entry di akhir
          return (a.o || "").localeCompare(b.o || "", "id") || a.d.kode.localeCompare(b.d.kode);
        });
        var prev = null, nOp = new Set(rowsOp.filter(function (r) { return r.o; }).map(function (r) { return r.o; })).size;
        h = '<table><thead><tr><th>Operator</th><th>Kode desa</th><th style="text-align:left">Desa</th><th>Kabupaten</th><th>Dokumen</th><th>Operator lain</th><th>Sampel</th><th>Belum</th><th>Entry</th></tr></thead>' +
          rowsOp.map(function (r) {
            var first = r.o !== prev; prev = r.o;
            var d = r.d, p = pct(d.c + d.e, d.t);
            return "<tr" + (first ? ' style="border-top:2px solid var(--line)"' : "") + "><td>" +
              (first ? (r.o ? "<b>" + esc(r.o) + "</b>" : '<span style="color:#c9ccd2">belum ada entry</span>') : "") +
              "</td><td>" + kodeFmt(d.kode) + '</td><td style="text-align:left">' + esc(tc(d.nama)) + "</td><td>" + esc(tc(kabName(d.kab))) +
              "</td><td>" + (r.o ? "<b>" + r.n + "</b>" + (r.e ? '<sup style="color:#D93636">' + r.e + "</sup>" : "") : "·") +
              "</td><td" + (r.lainN ? ' data-t="<b>Operator lain</b><br>' + esc(esc(r.lain)) + '"' : ' class="z"') + ">" + (r.lainN ? r.lainN + (r.lainE ? '<sup style="color:#D93636">' + r.lainE + "</sup>" : "") : "·") +
              "</td><td>" + d.t + "</td><td>" + (d.b || "·") +
              '</td><td><b style="color:' + (p >= 100 ? "#2E9E4F" : p > 0 ? "#b45309" : "#c9ccd2") + '">' + Math.round(p) + "%</b></td></tr>";
          }).join("") +
          '<tr class="tt"><td>Total</td><td></td><td style="text-align:left">' + fmt(rowsOp.length) + " baris · " + fmt(nOp) + " operator</td><td></td><td>" +
            fmt(rowsOp.reduce(function (z, r) { return z + r.n; }, 0)) + "</td><td></td><td></td><td></td><td></td></tr></table>";
      }
      $("rd").innerHTML = h;
    };
    $("rdq").oninput = draw; kabSel.onchange = draw; $("rdst").onchange = draw;
    $("rdsort").value = rdSort;
    $("rdsort").onchange = function () { rdSort = this.value; draw(); };
    draw();
  }

  $("btnXlsDesa").addEventListener("click", function () {
    if (!rdLast) { msg("xlsMsg", "Ambil data SPDT dulu.", "err"); return; }
    var opsTxt = function (d) {
      return Object.keys(d.ops).sort(function (a, b) { return (d.ops[b].c + d.ops[b].e) - (d.ops[a].c + d.ops[a].e); })
        .map(function (o) { var v = d.ops[o]; return o + " " + (v.c + v.e) + (v.e ? " (" + v.e + " error)" : ""); }).join("; ");
    };
    var s1 = [["Kode desa", "Desa", "Kabupaten", "Sampel", "Clean", "Error", "Belum", "Entry (%)", "Operator (jumlah dokumen)"]].concat(
      rdLast.D.slice().sort(function (a, b) { return a.kode.localeCompare(b.kode); }).map(function (d) {
        return [d.kode, tc(d.nama), tc(kabName(d.kab)), d.t, d.c, d.e, d.b, Math.round(pct(d.c + d.e, d.t)), opsTxt(d)];
      }));
    var s2 = [["Operator", "Kode desa", "Desa", "Kabupaten", "Dokumen", "Error", "Operator lain (dokumen)", "Operator lain (nama)"]];
    rdLast.O.slice().sort(function (a, b) { return a.o.localeCompare(b.o, "id"); }).forEach(function (p) {
      p.desa.slice().sort(function (a, b) { return a.d.kode.localeCompare(b.d.kode); }).forEach(function (x) {
        var others = Object.keys(x.d.ops).filter(function (o) { return o !== p.o; });
        s2.push([p.o, x.d.kode, tc(x.d.nama), tc(kabName(x.d.kab)), x.n, x.e,
          others.reduce(function (z, o) { return z + x.d.ops[o].c + x.d.ops[o].e; }, 0),
          others.map(function (o) { return o + " " + (x.d.ops[o].c + x.d.ops[o].e); }).join("; ")]);
      });
    });
    RK.download(RK.workbook([RK.sheetXml("Per Desa", s1), RK.sheetXml("Operator per Desa", s2)]), "rekap_desa_operator_" + dateWIT(Date.now()).replace(/-/g, "") + ".xls");
    msg("xlsMsg", "Terunduh · " + rdLast.D.length + " desa, " + rdLast.O.length + " operator", "ok");
  });

  // ---------- nama operator per akun ----------
  function aliasTable() {
    var um = spdt.userMap || {}, used = {};
    spdt.recs.forEach(function (r) { if (r.status !== "B" && r.uid != null) used[r.uid] = (used[r.uid] || 0) + 1; });
    var ids = Object.keys(used).sort(function (a, b) { return String((um[a] || {}).username).localeCompare(String((um[b] || {}).username)); });
    if (!ids.length) { $("alias").innerHTML = '<div class="note">Belum ada akun yang mengentry.</div>'; return; }
    $("alias").innerHTML = '<table><tr><th>Akun</th><th>Nama di SPDT</th><th>Dokumen</th><th>Nama operator</th></tr>' + ids.map(function (id) {
      var u = um[id] || {}, un = u.username || ("ID " + id);
      return "<tr><td>" + esc(un) + "</td><td>" + esc(u.nama || "") + "</td><td>" + used[id] + '</td><td><input type="text" data-un="' + esc(un) + '" value="' + esc(alias[un] || "") + '" placeholder="' + esc(u.nama || un) + '"></td></tr>';
    }).join("") + '</table><div class="note" style="margin-top:6px">Kosong = pakai nama di SPDT. Akun dengan nama operator sama dihitung sebagai satu operator.</div>';
  }
  $("alias").addEventListener("change", function (e) {
    var t = e.target; if (!t.dataset || t.dataset.un == null) return;
    var v = t.value.trim(); if (v) alias[t.dataset.un] = v; else delete alias[t.dataset.un];
    chrome.storage.local.set({ monAlias: alias });
    var y = window.scrollY; render(); window.scrollTo(0, y);
  });

  // ---------- target ----------
  function targetInputs() {
    var codes = RK.parseCodes($("kabs").value);
    $("targets").innerHTML = '<label>Target dokumen</label>' + codes.map(function (c) {
      return '<span>' + esc(tc(kabName(c))) + ' <input type="number" min="0" data-tg="' + c + '" value="' + (target[c] != null ? target[c] : (DEF_TARGET[c] || 0)) + '"></span>';
    }).join("");
    codes.forEach(function (c) { if (target[c] == null) target[c] = DEF_TARGET[c] || 0; });
  }
  $("targets").addEventListener("change", function (e) {
    var t = e.target; if (!t.dataset || t.dataset.tg == null) return;
    target[t.dataset.tg] = Math.max(0, parseInt(t.value, 10) || 0);
    chrome.storage.local.set({ monTarget: target });
    render();
  });
  $("kabs").addEventListener("change", function () { chrome.storage.local.set({ rekapKabs: $("kabs").value }); targetInputs(); });
  $("kd").addEventListener("change", function () { chrome.storage.local.set({ rekapKd: $("kd").value }); });
  $("subsek").addEventListener("change", function () { chrome.storage.local.set({ rekapSub: $("subsek").value }); });

  // ---------- ambil data ----------
  $("btnLoad").addEventListener("click", async function () {
    var codes = RK.parseCodes($("kabs").value), kd = ($("kd").value || "08").trim();
    if (!codes.length) { msg("loadMsg", "Isi kode kabupaten dulu.", "err"); return; }
    chrome.storage.local.set({ rekapKabs: $("kabs").value, rekapKd: kd });
    this.disabled = true; msg("loadMsg", "Mengambil data sampel dari tab SPDT…");
    try {
      RK.reset();
      var c = await RK.load(codes, kd);
      spdt = { recs: c.recs, userMap: c.userMap, kabName: c.kabName, codes: codes, kd: kd, at: Date.now() };
      chrome.storage.local.set({ verifSpdt: spdt }).catch(function (e) { console.warn("[monitoring] gagal simpan snapshot:", e); });
      targetInputs(); render();
      msg("loadMsg", "Terambil " + fmt(c.recs.length) + " sampel, pukul " + timeWIT(spdt.at) + " WIT.", "ok");
    } catch (e) {
      msg("loadMsg", "Gagal: " + (e && e.message ? e.message : e), "err");
    } finally { this.disabled = false; }
  });

  // ---------- unduh .xls (dulu di popup "Rekap entry") ----------
  async function runXls(btn, job) {
    var codes = RK.parseCodes($("kabs").value);
    if (!codes.length) { msg("xlsMsg", "Isi kode kabupaten dulu.", "err"); return; }
    btn.disabled = true; msg("xlsMsg", "Menyiapkan unduhan…");
    try { msg("xlsMsg", await job(codes), "ok"); }
    catch (e) { msg("xlsMsg", "Gagal: " + (e && e.message ? e.message : e), "err"); }
    finally { btn.disabled = false; }
  }
  $("btnXls").addEventListener("click", function () {
    runXls(this, async function (codes) {
      var res = await RK.generate(codes, ($("kd").value || "08").trim(), ($("subsek").value || "").trim());
      return "Terunduh · " + res.selesai + " selesai / " + res.total + " sampel";
    });
  });
  $("btnXlsSimple").addEventListener("click", function () {
    runXls(this, async function (codes) {
      var res = await RK.generateSimple(codes);
      return "Terunduh · " + res.petugas + " petugas · " + res.total + " entri";
    });
  });

  // ---------- cetak PDF (Folio) ----------
  var titleOrig = document.title;
  window.addEventListener("beforeprint", function () {
    document.title = "Monitoring Entry SPDT " + dateWIT(spdt && spdt.at ? spdt.at : Date.now());
    $("printinfo").textContent = "Dicetak " + full(dateWIT(Date.now())) + " pukul " + timeWIT(Date.now()) + " WIT";
    tip.style.display = "none";
  });
  window.addEventListener("afterprint", function () { document.title = titleOrig; });
  $("btnPrint").addEventListener("click", function () {
    if (!spdt) { msg("xlsMsg", "Ambil data SPDT dulu.", "err"); return; }
    window.print();
  });

  // ---------- tooltip ----------
  var tip = $("tip");
  document.addEventListener("mousemove", function (e) {
    var el = e.target.closest && e.target.closest("[data-t]");
    if (!el) { tip.style.display = "none"; return; }
    tip.innerHTML = el.getAttribute("data-t"); tip.style.display = "block";
    var x = e.clientX + 14, y = e.clientY + 14, r = tip.getBoundingClientRect();
    if (x + r.width > innerWidth) x = e.clientX - r.width - 14;
    if (y + r.height > innerHeight) y = e.clientY - r.height - 14;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  });

  // snapshot SPDT diperbarui di tab lain → ikut diperbarui
  chrome.storage.onChanged.addListener(function (ch, area) {
    if (area !== "local") return;
    if (ch.verifSpdt && ch.verifSpdt.newValue && (!spdt || ch.verifSpdt.newValue.at !== spdt.at)) { spdt = ch.verifSpdt.newValue; targetInputs(); render(); }
  });

  // ---------- init ----------
  (async function () {
    var v = await chrome.storage.local.get({ rekapKabs: "", rekapKd: "08", verifSpdt: null, monTarget: null, monAlias: {}, rekapSub: "" });
    $("kd").value = v.rekapKd || "08";
    $("subsek").value = v.rekapSub || "";
    target = v.monTarget || {};
    alias = v.monAlias || {};
    if (v.verifSpdt && Array.isArray(v.verifSpdt.recs)) {
      spdt = v.verifSpdt;
      if (!spdt.codes || !spdt.codes.length) spdt.codes = Array.from(new Set(spdt.recs.map(function (r) { return r.code; }))).sort();
      msg("loadMsg", "Memakai data SPDT tersimpan, diambil " + (spdt.at ? dlab(dateWIT(spdt.at)) + " pukul " + timeWIT(spdt.at) + " WIT" : "sebelumnya") + ". Klik \"Ambil data SPDT\" untuk memperbarui.");
    }
    $("kabs").value = v.rekapKabs || (spdt && spdt.codes.join(", ")) || "9702, 9705, 9706";
    targetInputs();
    render();
  })();
})();
