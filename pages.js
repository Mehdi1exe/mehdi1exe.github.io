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
      outlet.innerHTML = title('NACH DER PARTIE', 'Partieanalyse', 'Bewertungsverlauf, Zugqualität und Genauigkeit für beide Seiten. Die Analyse nutzt die lokal verfügbare Schach-Engine.') +
        `<div class="analysis-actions"><button id="runAnalysisPage" class="page-action">Analyse starten / aktualisieren</button><span class="analysis-note" id="analysisPageHint">Die Analyse kann je nach Gerät etwas dauern.</span></div>
        <div class="analysis-overview"><div class="analysis-stat"><strong id="analysisWhite">—</strong><span>Genauigkeit Weiß</span></div><div class="analysis-stat"><strong id="analysisBlack">—</strong><span>Genauigkeit Schwarz</span></div><div class="analysis-stat"><strong id="analysisEngine">Engine</strong><span>Analysemodus</span></div></div>
        <div class="page-panel" id="analysisResultsPanel"><h2>Bewertungsverlauf &amp; Zug-für-Zug-Analyse</h2></div>`;
      rememberAndMove('analysis', $('analysisResultsPanel'), true);
      const info = $('anaInfo');
      $('runAnalysisPage').addEventListener('click', () => {
        const btn = $('analyse');
        if (btn) btn.click();
        $('analysisPageHint').textContent = 'Analyse läuft – die Ergebnisse erscheinen hier.';
      });
      const refreshStats = () => {
        const text = $('anaInfo')?.textContent || '';
        const w = text.match(/Weiß\s+(\d+)\s*%/i);
        const b = text.match(/Schwarz\s+(\d+)\s*%/i);
        if (w) $('analysisWhite').textContent = w[1] + '%';
        if (b) $('analysisBlack').textContent = b[1] + '%';
        if (/Stockfish/i.test(text)) $('analysisEngine').textContent = 'Stockfish';
        else if (/Notfall-Engine/i.test(text)) $('analysisEngine').textContent = 'Basis-Engine';
      };
      refreshStats();
      // Observe engine output as results arrive.
      if (info) new MutationObserver(refreshStats).observe(info, {childList:true,subtree:true,characterData:true});
      if (list && !list.children.length) $('analysisMovesPanel').insertAdjacentHTML('beforeend','<div class="page-empty">Noch keine Analyse vorhanden. Starte eine Partie und klicke anschließend auf „Analyse starten“.</div>');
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