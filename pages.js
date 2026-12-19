(() => {
  const $ = (id) => document.getElementById(id);
  const outlet = $('subpageContent');
  const page = $('subpage');
  if (!outlet || !page) return;

  const moved = new Map();
  const rememberAndMove = (id, target, forceVisible = false) => {
    const node = $(id);
    if (!node) return null;
    if (!moved.has(id)) {
      const marker = document.createComment(`restore:${id}`);
      node.parentNode.insertBefore(marker, node);
      moved.set(id, { node, marker, hidden: node.hidden, open: node.open });
    }
    if (forceVisible) node.hidden = false;
    target.appendChild(node);
    return node;
  };
  const restore = () => {
    for (const [id, entry] of [...moved.entries()].reverse()) {
      if (entry.marker.parentNode) entry.marker.parentNode.insertBefore(entry.node, entry.marker);
      entry.marker.remove();
      entry.node.hidden = entry.hidden;
      if ('open' in entry.node && entry.open !== undefined) entry.node.open = entry.open;
      moved.delete(id);
    }
    outlet.replaceChildren();
  };
  const title = (eyebrow, heading, lead, action = '') =>
    `<div class="subpage-title"><div><span class="eyebrow">${eyebrow}</span><h1>${heading}</h1><p class="subpage-lead">${lead}</p></div>${action}</div>`;
  const panel = (heading, inner) =>
    `<section class="page-panel"><h2>${heading}</h2>${inner}</section>`;

  function setActive(route) {
    document.querySelectorAll('[data-page]').forEach(a => {
      const active = a.dataset.page === route || (route === 'games' && a.dataset.page === 'games');
      a.classList.toggle('is-active', active);
      if (a.matches('.rail-link')) {
        if (active) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
    });
  }

  function openPage(route) {
    restore();
    if (route === 'play' || !route) {
      document.body.classList.remove('page-open');
      page.hidden = true;
      setActive('play');
      return;
    }
    document.body.classList.add('page-open');
    page.hidden = false;
    setActive(route);

    if (route === 'games') {
      outlet.innerHTML = title('DEINE SCHACHBIBLIOTHEK', 'Partien', 'Sieh dir die Zugfolge deiner aktuellen Partie an und starte von hier aus eine neue Analyse.') +
        `<div class="page-grid"><div id="gameMovesPanel" class="page-panel"><h2>Zugliste</h2><p class="analysis-note">Die Züge werden während deiner Partie automatisch ergänzt.</p></div><div class="page-panel"><h2>Weiter geht’s</h2><p class="analysis-note">Du kannst deine aktuelle Partie direkt analysieren oder zum Brett zurückkehren.</p><div class="analysis-actions"><button class="page-action" id="openAnalysisFromGames">Partie analysieren</button><button class="page-back" id="backToBoard">Zum Schachbrett</button></div></div></div>`;
      rememberAndMove('moves', $('gameMovesPanel'));
      $('openAnalysisFromGames').addEventListener('click', () => openPage('analysis'));
      $('backToBoard').addEventListener('click', () => openPage('play'));
    } else if (route === 'players') {
      outlet.innerHTML = title('COMMUNITY', 'Spieler & Profil', 'Dein Fortschritt und deine Spielerinformationen auf einer eigenen Seite.');
      const grid = document.createElement('div');
      grid.className = 'page-grid';
      const profile = document.createElement('div');
      profile.className = 'page-panel';
      profile.innerHTML = '<h2>Dein Profil</h2>';
      const online = document.createElement('div');
      online.className = 'page-panel';
      online.innerHTML = '<h2>Online spielen & Freunde</h2><p class="analysis-note">Finde Gegner oder spiele mit Freunden.</p>';
      grid.append(profile, online); outlet.append(grid);
      rememberAndMove('community', profile);
      const onlinePanel = $('onlinePanel');
      if (onlinePanel) {
        if (!moved.has('onlinePanel')) {
          const marker = document.createComment('restore:onlinePanel');
          onlinePanel.parentNode.insertBefore(marker, onlinePanel);
          moved.set('onlinePanel', {node:onlinePanel, marker, hidden:onlinePanel.hidden, open:onlinePanel.open});
        }
        onlinePanel.hidden = false;
        online.appendChild(onlinePanel);
      }
    } else if (route === 'design') {
      outlet.innerHTML = title('PERSÖNLICHES DESIGN', 'Dein Schachbrett', 'Passe Farben, Figuren und Figurengröße an. Deine bestehende Design-Auswahl bleibt erhalten.');
      const box = document.createElement('div');
      box.className = 'page-panel'; box.innerHTML = '<h2>Darstellung</h2>';
      outlet.appendChild(box);
      rememberAndMove('lookbox', box, true); $('lookbox').open = true;
    } else if (route === 'analysis') {
      outlet.innerHTML = title('CHESS.DE GAME REVIEW', 'Partie-Review', 'Analysiere deine Partie Zug für Zug: Bewertungsverlauf, Genauigkeit und alternative Züge.') +
        `<div class="review-toolbar"><div class="review-tabs" role="tablist" aria-label="Analyseansicht"><button class="review-tab active" data-review-tab="overview" role="tab" aria-selected="true">Übersicht</button><button class="review-tab" data-review-tab="moves" role="tab" aria-selected="false">Züge</button></div><button id="runAnalysisPage" class="page-action">♟ Analyse starten</button></div>
        <p class="analysis-note" id="analysisPageHint">Starte die Analyse nach einer beendeten Partie. Die Berechnung läuft lokal mit der verfügbaren Schach-Engine.</p>
        <div class="review-stats"><div class="review-stat"><span>Weiß · Genauigkeit</span><strong id="analysisWhite">—</strong></div><div class="review-stat"><span>Schwarz · Genauigkeit</span><strong id="analysisBlack">—</strong></div><div class="review-stat"><span>Engine</span><strong id="analysisEngine">Bereit</strong></div><div class="review-stat"><span>Analysierte Züge</span><strong id="analysisMoveCount">—</strong></div></div>
        <div class="review-layout"><section class="page-panel review-graph-panel"><div class="review-panel-head"><div><span class="eyebrow">PARTIEVERLAUF</span><h2>Bewertung</h2></div><span class="review-legend"><i></i> Weiß-Vorteil</span></div><div id="reviewGraphMount"></div><p class="analysis-note">Die Kurve zeigt, wie sich die Stellung während der Partie verändert hat.</p></section><section class="page-panel review-moves-panel"><div class="review-panel-head"><div><span class="eyebrow">ZUG FÜR ZUG</span><h2>Zugqualität</h2></div><span class="analysis-chip">ENGINE</span></div><div id="reviewMovesMount"></div></section></div>
        <section class="page-panel review-info-panel"><h2>Analyse-Details</h2><p id="reviewInfoMount" class="analysis-note">Noch keine Analyse durchgeführt.</p><div class="review-key"><span><i class="best"></i Bester Zug</span><span><i class="good"></i>Gut / solide</span><span><i class="inacc"></i>Ungenauigkeit</span><span><i class="mistake"></i>Fehler / Patzer</span></div></section>`;
      rememberAndMove('analysis', $('reviewMovesMount'), true);
      const graph = $('graph'), list = $('anaList'), info = $('anaInfo');
      if (graph) $('reviewGraphMount').appendChild(graph);
      if (list) $('reviewMovesMount').appendChild(list);
      if (info) $('reviewInfoMount').appendChild(info);
      $('runAnalysisPage').addEventListener('click', () => {
        const btn = $('analyse');
        if (btn) btn.click();
        $('analysisPageHint').textContent = 'Analyse läuft … Bitte warte, bis die Engine alle Stellungen geprüft hat.';
      });
      const refreshStats = () => {
        const text = info?.textContent || '';
        const w = text.match(/Weiß\s+(\d+)\s*%/i), b = text.match(/Schwarz\s+(\d+)\s*%/i);
        if (w) $('analysisWhite').textContent = w[1] + '%';
        if (b) $('analysisBlack').textContent = b[1] + '%';
        if (/Stockfish/i.test(text)) $('analysisEngine').textContent = 'Stockfish';
        else if (/Notfall-Engine/i.test(text)) $('analysisEngine').textContent = 'Basis-Engine';
        if (list && list.children.length) $('analysisMoveCount').textContent = list.children.length;
        if (text) $('analysisPageHint').textContent = 'Analyse abgeschlossen. Wähle einen Zug aus der Liste, um die Bewertung nachzuvollziehen.';
      };
      refreshStats();
      if (info) new MutationObserver(refreshStats).observe(info, {childList:true,subtree:true,characterData:true});
      if (list) new MutationObserver(refreshStats).observe(list, {childList:true,subtree:true,characterData:true});
      outlet.querySelectorAll('[data-review-tab]').forEach(tab => tab.addEventListener('click', () => {
        outlet.querySelectorAll('[data-review-tab]').forEach(t => { const active=t===tab; t.classList.toggle('active',active); t.setAttribute('aria-selected',String(active)); });
        const movesOnly = tab.dataset.reviewTab === 'moves';
        $('reviewGraphMount').closest('.review-graph-panel').hidden = movesOnly;
        $('reviewMovesMount').closest('.review-moves-panel').hidden = !movesOnly;
        $('reviewInfoMount').closest('.review-info-panel').hidden = movesOnly;
      }));
    }
  }

  document.addEventListener('click', event => {
    const link = event.target.closest('[data-page]');
    if (!link) return;
    const route = link.dataset.page;
    if (!route) return;
    event.preventDefault();
    history.replaceState(null, '', '#' + route);
    openPage(route);
  });
  const boardAnalyseButton = $('analyse');
  if (boardAnalyseButton) boardAnalyseButton.addEventListener('click', () => {
    if (!document.body.classList.contains('page-open')) {
      setTimeout(() => openPage('analysis'), 0);
    }
  });

  $('pageBack').addEventListener('click', () => {
    history.replaceState(null, '', '#play');
    openPage('play');
  });
  window.addEventListener('hashchange', () => {
    const route = location.hash.replace('#','');
    if (['play','games','players','design','analysis'].includes(route)) openPage(route);
  });
  const initial = location.hash.replace('#','');
  if (['games','players','design','analysis'].includes(initial)) openPage(initial);
  else setActive('play');
})();