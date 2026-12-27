// Page-specific skeleton loading templates tailored to each route's real visual structure.
// Used both during client-side route transitions and during in-page async API loads.

function htmlToFragment(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html.trim();
  return tpl.content;
}

export function renderMapListSkeleton(container, count = 4) {
  if (!container) return;
  container.replaceChildren();
  for (let i = 0; i < count; i += 1) {
    container.appendChild(
      htmlToFragment(`
        <div class="skel-map-row" aria-hidden="true">
          <div class="skel-row-between">
            <span class="skeleton skel-line" style="width: 58%; height: 15px"></span>
            <span class="skeleton skel-pill" style="width: 62px"></span>
          </div>
          <div class="skel-row-between">
            <span class="skeleton skel-pill" style="width: 48%; height: 18px"></span>
            <span class="skeleton skel-line" style="width: 28%; height: 12px"></span>
          </div>
        </div>
      `),
    );
  }
}

export function renderRoadsAuthoritySkeleton(container, count = 3) {
  if (!container) return;
  container.replaceChildren();
  for (let i = 0; i < count; i += 1) {
    container.appendChild(
      htmlToFragment(`
        <div class="skeleton-card skel-auth-card" aria-hidden="true">
          <div class="skel-row-between">
            <span class="skeleton skel-line" style="width: 66%; height: 16px"></span>
            <span class="skeleton skel-line" style="width: 28px; height: 22px"></span>
          </div>
          <div class="skel-pill-row">
            <span class="skeleton skel-pill" style="width: 64px"></span>
            <span class="skeleton skel-pill" style="width: 56px"></span>
            <span class="skeleton skel-pill" style="width: 60px"></span>
          </div>
        </div>
      `),
    );
  }
}

export function renderRoadsGridSkeleton(container, count = 6) {
  if (!container) return;
  container.replaceChildren();
  for (let i = 0; i < count; i += 1) {
    container.appendChild(
      htmlToFragment(`
        <div class="skel-road-card" aria-hidden="true">
          <div class="skeleton skel-media-4x3"></div>
          <div class="skel-road-body">
            <div class="skel-row-between">
              <span class="skeleton skel-line" style="width: 62%; height: 16px"></span>
              <span class="skeleton skel-pill" style="width: 60px"></span>
            </div>
            <span class="skeleton skel-pill" style="width: 54%; height: 20px"></span>
            <span class="skeleton skel-line" style="width: 42%; height: 12px"></span>
            <div class="skel-action-row">
              <span class="skeleton skel-btn" style="flex: 1"></span>
              <span class="skeleton skel-btn" style="flex: 1"></span>
            </div>
          </div>
        </div>
      `),
    );
  }
}

export function renderSpotCardsSkeleton(container, count = 2) {
  if (!container) return;
  container.replaceChildren();
  for (let i = 0; i < count; i += 1) {
    container.appendChild(
      htmlToFragment(`
        <div class="skel-spot-card" aria-hidden="true">
          <div class="skeleton skel-media-4x3"></div>
          <div class="skel-spot-body">
            <div class="skel-row-between">
              <span class="skeleton skel-line" style="width: 34%; height: 18px"></span>
              <div class="skel-pill-row">
                <span class="skeleton skel-pill" style="width: 72px"></span>
                <span class="skeleton skel-pill" style="width: 96px"></span>
              </div>
            </div>
            <span class="skeleton skel-line" style="width: 100%; height: 34px"></span>
            <div class="skel-dl">
              <span class="skeleton skel-line" style="width: 78%"></span>
              <span class="skeleton skel-line" style="width: 62%"></span>
              <span class="skeleton skel-line" style="width: 86%"></span>
            </div>
            <div class="skel-sev-row">
              <span class="skeleton skel-btn"></span>
              <span class="skeleton skel-btn"></span>
              <span class="skeleton skel-btn"></span>
            </div>
            <div class="skel-action-row">
              <span class="skeleton skel-btn" style="flex: 1"></span>
              <span class="skeleton skel-btn" style="flex: 1"></span>
            </div>
          </div>
        </div>
      `),
    );
  }
}

export function renderReportCardsSkeleton(container, count = 1) {
  if (!container) return;
  container.replaceChildren();
  for (let i = 0; i < count; i += 1) {
    container.appendChild(
      htmlToFragment(`
        <div class="skeleton-card skel-report-card" aria-hidden="true">
          <div class="skel-row-between">
            <span class="skeleton skel-line" style="width: 48%; height: 18px"></span>
            <span class="skeleton skel-pill" style="width: 92px"></span>
          </div>
          <span class="skeleton" style="width: 100%; height: 112px"></span>
          <div class="skel-action-row">
            <span class="skeleton skel-btn" style="width: 150px"></span>
            <span class="skeleton skel-btn" style="width: 150px"></span>
          </div>
        </div>
      `),
    );
  }
}

function bandSkeletonHtml(withSteps = false) {
  return `
    <section class="page-band" aria-hidden="true">
      <div class="page-band-inner">
        <div class="flow-bar">
          ${
            withSteps
              ? `<div class="skel-pill-row">
                   <span class="skeleton skel-band-pill" style="width: 92px"></span>
                   <span class="skeleton skel-band-pill" style="width: 126px"></span>
                   <span class="skeleton skel-band-pill" style="width: 128px"></span>
                 </div>`
              : `<span class="skeleton skel-band-pill" style="width: 210px"></span>`
          }
          <span class="skeleton skel-band-pill" style="width: 138px"></span>
        </div>
        <div class="skel-band-head">
          <span class="skeleton skel-band-title"></span>
          <span class="skeleton skel-band-desc"></span>
        </div>
      </div>
    </section>
  `;
}

export function buildRouteSkeletonHtml(route) {
  if (route === "map") {
    return `
      ${bandSkeletonHtml(false)}
      <div class="page-body" aria-hidden="true">
        <section class="map-command-deck">
          <div class="map-deck-stage">
            <div class="skeleton skel-map-canvas"></div>
            <div class="map-control-bar skel-control-bar">
              <div class="skel-pill-row" style="padding: 0.5rem 0.75rem">
                <span class="skeleton skel-pill" style="width: 56px; height: 28px"></span>
                <span class="skeleton skel-pill" style="width: 72px; height: 28px"></span>
                <span class="skeleton skel-pill" style="width: 84px; height: 28px"></span>
                <span class="skeleton skel-pill" style="width: 66px; height: 28px"></span>
              </div>
              <span class="skeleton skel-btn" style="width: 118px; height: 34px"></span>
            </div>
          </div>
          <aside class="map-deck-sidebar">
            <div class="kpi-strip">
              ${Array.from(
                { length: 4 },
                () => `
                  <div class="kpi-cell">
                    <span class="skeleton skel-line" style="width: 48px; height: 11px"></span>
                    <span class="skeleton skeleton-kpi"></span>
                  </div>
                `,
              ).join("")}
            </div>
            <div class="road-list-head">
              <span class="skeleton skel-line" style="width: 168px; height: 15px"></span>
              <span class="skeleton skel-btn" style="width: 68px; height: 32px"></span>
            </div>
            <div class="public-map-list">
              ${Array.from(
                { length: 4 },
                () => `
                  <div class="skel-map-row">
                    <div class="skel-row-between">
                      <span class="skeleton skel-line" style="width: 58%; height: 15px"></span>
                      <span class="skeleton skel-pill" style="width: 62px"></span>
                    </div>
                    <div class="skel-row-between">
                      <span class="skeleton skel-pill" style="width: 48%; height: 18px"></span>
                      <span class="skeleton skel-line" style="width: 28%; height: 12px"></span>
                    </div>
                  </div>
                `,
              ).join("")}
            </div>
          </aside>
        </section>
      </div>
    `;
  }

  if (route === "roads") {
    return `
      ${bandSkeletonHtml(false)}
      <div class="page-body" aria-hidden="true">
        <div class="authority-summary-strip">
          ${Array.from(
            { length: 3 },
            () => `
              <div class="skeleton-card skel-auth-card">
                <div class="skel-row-between">
                  <span class="skeleton skel-line" style="width: 66%; height: 16px"></span>
                  <span class="skeleton skel-line" style="width: 28px; height: 22px"></span>
                </div>
                <div class="skel-pill-row">
                  <span class="skeleton skel-pill" style="width: 64px"></span>
                  <span class="skeleton skel-pill" style="width: 56px"></span>
                  <span class="skeleton skel-pill" style="width: 60px"></span>
                </div>
              </div>
            `,
          ).join("")}
        </div>
        <section class="roads-directory-deck">
          <div class="roads-toolbar">
            <span class="skeleton skel-line" style="width: 180px; height: 18px"></span>
            <div class="roads-controls-grid">
              <span class="skeleton" style="height: 40px"></span>
              <span class="skeleton" style="height: 40px"></span>
              <span class="skeleton" style="height: 40px"></span>
              <span class="skeleton" style="height: 40px"></span>
            </div>
          </div>
          <div class="public-reports-grid">
            ${Array.from(
              { length: 3 },
              () => `
                <div class="skel-road-card">
                  <div class="skeleton skel-media-4x3"></div>
                  <div class="skel-road-body">
                    <span class="skeleton skel-line" style="width: 64%; height: 16px"></span>
                    <span class="skeleton skel-pill" style="width: 52%; height: 20px"></span>
                    <span class="skeleton skel-line" style="width: 40%; height: 12px"></span>
                  </div>
                </div>
              `,
            ).join("")}
          </div>
        </section>
      </div>
    `;
  }

  if (route === "capture") {
    return `
      ${bandSkeletonHtml(true)}
      <div class="page-body" aria-hidden="true">
        <div class="capture-deck">
          <div class="camera-pane">
            <div class="mode-switch">
              <div style="padding: 0.85rem; display: flex; justify-content: center">
                <span class="skeleton skel-line" style="width: 96px; height: 16px"></span>
              </div>
              <div style="padding: 0.85rem; display: flex; justify-content: center; border-left: 1px solid var(--border)">
                <span class="skeleton skel-line" style="width: 96px; height: 16px"></span>
              </div>
            </div>
            <div class="skeleton skel-media-4x3"></div>
            <div class="capture-actions">
              <span class="skeleton skel-btn" style="height: 46px"></span>
              <span class="skeleton skel-btn" style="height: 46px"></span>
            </div>
          </div>
          <aside class="telemetry-pane">
            <div class="telemetry-section">
              <span class="skeleton skel-line" style="width: 46%; height: 14px"></span>
              <span class="skeleton skel-line" style="width: 54%; height: 24px"></span>
              <span class="skeleton skel-line" style="width: 88%"></span>
            </div>
            <div class="telemetry-section">
              <span class="skeleton skel-line" style="width: 52%; height: 14px"></span>
              <span class="skeleton skel-line" style="width: 82%"></span>
            </div>
            <div class="telemetry-section is-subtle">
              <span class="skeleton skel-line" style="width: 58%; height: 16px"></span>
              <span class="skeleton skel-line" style="width: 92%"></span>
              <span class="skeleton skel-line" style="width: 74%"></span>
            </div>
          </aside>
        </div>
      </div>
    `;
  }

  if (route === "reports") {
    return `
      ${bandSkeletonHtml(true)}
      <div class="page-body" aria-hidden="true">
        <div class="manage-table-wrap">
          <div class="skel-map-row">
            <div class="skel-row-between">
              <span class="skeleton skel-line" style="width: 44%; height: 16px"></span>
              <span class="skeleton skel-pill" style="width: 78px"></span>
            </div>
            <span class="skeleton skel-line" style="width: 62%; height: 12px"></span>
          </div>
          <div class="skel-map-row">
            <div class="skel-row-between">
              <span class="skeleton skel-line" style="width: 38%; height: 16px"></span>
              <span class="skeleton skel-pill" style="width: 78px"></span>
            </div>
            <span class="skeleton skel-line" style="width: 54%; height: 12px"></span>
          </div>
        </div>
        <div class="skeleton-card">
          <div class="skel-row-between">
            <span class="skeleton skel-line" style="width: 46%; height: 18px"></span>
            <span class="skeleton skel-pill" style="width: 84px"></span>
          </div>
          <span class="skeleton skel-line" style="width: 100%; height: 42px"></span>
          <span class="skeleton skel-line" style="width: 100%; height: 42px"></span>
        </div>
      </div>
    `;
  }

  if (route === "review") {
    return `
      ${bandSkeletonHtml(true)}
      <div class="page-body" aria-hidden="true">
        <div class="skel-spot-card">
          <div class="skeleton skel-media-4x3"></div>
          <div class="skel-spot-body">
            <div class="skel-row-between">
              <span class="skeleton skel-line" style="width: 34%; height: 18px"></span>
              <span class="skeleton skel-pill" style="width: 96px"></span>
            </div>
            <span class="skeleton skel-line" style="width: 78%"></span>
            <div class="skel-sev-row">
              <span class="skeleton skel-btn"></span>
              <span class="skeleton skel-btn"></span>
              <span class="skeleton skel-btn"></span>
            </div>
            <span class="skeleton" style="width: 100%; height: 150px"></span>
            <div class="skel-action-row">
              <span class="skeleton skel-btn" style="flex: 1"></span>
              <span class="skeleton skel-btn" style="flex: 1"></span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  if (route === "report-detail") {
    return `
      ${bandSkeletonHtml(false)}
      <div class="page-body" aria-hidden="true">
        <div class="skeleton-card skel-report-card">
          <div class="skel-row-between">
            <span class="skeleton skel-line" style="width: 48%; height: 20px"></span>
            <span class="skeleton skel-pill" style="width: 96px"></span>
          </div>
          <span class="skeleton" style="width: 100%; height: 148px"></span>
          <span class="skeleton" style="width: 100%; height: 56px"></span>
          <div class="skel-action-row">
            <span class="skeleton skel-btn" style="width: 160px"></span>
            <span class="skeleton skel-btn" style="width: 160px"></span>
          </div>
        </div>
      </div>
    `;
  }

  // About route skeleton
  return `
    <section class="about-hero" aria-hidden="true">
      <div class="about-hero-inner" style="display: flex; flex-direction: column; align-items: center; gap: 0.9rem">
        <span class="skeleton" style="width: min(520px, 90%); height: 38px"></span>
        <span class="skeleton skel-line" style="width: min(460px, 82%); height: 16px"></span>
        <span class="skeleton skel-line" style="width: min(340px, 68%); height: 16px"></span>
        <div class="skel-pill-row" style="justify-content: center; margin-top: 0.4rem">
          <span class="skeleton skel-btn" style="width: 162px; height: 46px"></span>
          <span class="skeleton skel-btn" style="width: 162px; height: 46px"></span>
        </div>
      </div>
    </section>
    <section class="about-relay" aria-hidden="true" style="gap: 1.5rem">
      <div class="skeleton-card" style="min-height: 220px; border-radius: 36px; padding: 2rem">
        <span class="skeleton skel-pill" style="width: 74px"></span>
        <span class="skeleton skel-line" style="width: 48%; height: 24px"></span>
        <span class="skeleton skel-line" style="width: 84%"></span>
        <span class="skeleton skel-line" style="width: 70%"></span>
      </div>
      <div class="skeleton-card" style="min-height: 220px; border-radius: 36px; padding: 2rem">
        <span class="skeleton skel-pill" style="width: 74px"></span>
        <span class="skeleton skel-line" style="width: 44%; height: 24px"></span>
        <span class="skeleton skel-line" style="width: 80%"></span>
        <span class="skeleton skel-line" style="width: 66%"></span>
      </div>
    </section>
  `;
}
