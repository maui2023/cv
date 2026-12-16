(() => {
  'use strict';

  const deepClone = (obj) => JSON.parse(JSON.stringify(obj));

  const escapeHtml = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const safeUrl = (url) => {
    const val = String(url ?? '').trim();
    if (!val) return '#';
    if (/^(https?:\/\/|mailto:|\/|\.{1,2}\/|img\/)/i.test(val)) return val;
    return '#';
  };

  let state = deepClone(window.CV_DATA || {});
  let savedSnapshot = JSON.stringify(state);
  let editMode = false;
  let viewMode = 'cv'; // 'cv' | 'resume'
  let localCmsAvailable = false;
  let activeModalCommit = null;

  const cvRoot = document.getElementById('cv-root');
  const btnModeCv = document.getElementById('btn-mode-cv');
  const btnModeResume = document.getElementById('btn-mode-resume');
  const togglePhoto = document.getElementById('toggle-photo');
  const toggleReferences = document.getElementById('toggle-references');
  const wrapToggleReferences = document.getElementById('wrap-toggle-references');
  const toggleCompact = document.getElementById('toggle-compact');
  const wrapResumeRoles = document.getElementById('wrap-resume-roles');
  const selectResumeRoles = document.getElementById('select-resume-roles');
  const btnToggleEdit = document.getElementById('btn-toggle-edit');
  const btnSave = document.getElementById('btn-save');
  const btnDiscard = document.getElementById('btn-discard');
  const btnExportJson = document.getElementById('btn-export-json');
  const btnGenerateResume = document.getElementById('btn-generate-resume');
  const btnPrint = document.getElementById('btn-print');
  const cmsStatus = document.getElementById('cms-status');
  const dirtyBadge = document.getElementById('dirty-badge');

  const modalBackdrop = document.getElementById('editor-modal');
  const modalTitle = document.getElementById('modal-title');
  const modalBody = document.getElementById('modal-body');
  const editorForm = document.getElementById('editor-form');
  const modalClose = document.getElementById('modal-close');
  const modalCancel = document.getElementById('modal-cancel');
  const toastEl = document.getElementById('toast');

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3600);
  }

  function isLocalEnvironment() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('edit') === '1') return true;
    const host = window.location.hostname;
    return (
      window.location.protocol === 'file:' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === ''
    );
  }

  function isDirty() {
    return JSON.stringify(state) !== savedSnapshot;
  }

  function syncToolbar() {
    const settings = state.settings || {};
    const isResume = viewMode === 'resume';

    btnModeCv.classList.toggle('active', !isResume);
    btnModeResume.classList.toggle('active', isResume);
    cvRoot.classList.toggle('resume-mode', isResume);

    togglePhoto.checked = settings.showPhoto !== false;
    toggleReferences.checked = settings.showReferences !== false;
    toggleCompact.checked = Boolean(settings.compactPrint);
    wrapToggleReferences.classList.toggle('hidden', isResume);
    wrapResumeRoles.classList.toggle('hidden', !isResume);

    const maxRoles = settings.resumeMaxRoles !== undefined ? String(settings.resumeMaxRoles) : '4';
    selectResumeRoles.value = maxRoles;

    document.body.classList.toggle('compact-print', Boolean(settings.compactPrint));
    document.body.classList.toggle('edit-mode', editMode);

    btnToggleEdit.classList.toggle('active', editMode);
    btnToggleEdit.textContent = editMode ? 'Exit Edit Mode' : 'Edit Mode';

    const dirty = isDirty();
    dirtyBadge.classList.toggle('hidden', !dirty);
    btnSave.classList.toggle('hidden', !editMode);
    btnDiscard.classList.toggle('hidden', !editMode || !dirty);
    btnExportJson.classList.toggle('hidden', !editMode);
    btnGenerateResume.classList.toggle('hidden', !isResume && !editMode);
    cmsStatus.classList.toggle('hidden', !editMode);

    btnPrint.textContent = isResume ? 'Print / Save Resume PDF' : 'Print / Save PDF';

    if (localCmsAvailable) {
      cmsStatus.textContent = 'Local CMS Connected';
      cmsStatus.className = editMode ? 'status-pill connected' : 'status-pill connected hidden';
    } else {
      cmsStatus.textContent = 'Static Mode (Save downloads file)';
      cmsStatus.className = editMode ? 'status-pill static' : 'status-pill static hidden';
    }
  }

  function itemButtons(section, index, total) {
    if (!editMode) return '';
    return `
      <span class="item-actions no-print">
        <button type="button" class="mini-btn" data-action="move-up" data-section="${section}" data-index="${index}" ${index === 0 ? 'disabled' : ''} title="Move up">&uarr;</button>
        <button type="button" class="mini-btn" data-action="move-down" data-section="${section}" data-index="${index}" ${index === total - 1 ? 'disabled' : ''} title="Move down">&darr;</button>
        <button type="button" class="mini-btn accent" data-action="edit-item" data-section="${section}" data-index="${index}">Edit</button>
        <button type="button" class="mini-btn danger" data-action="delete-item" data-section="${section}" data-index="${index}">Del</button>
      </span>
    `;
  }

  function sectionHeader(title, sectionKey, addLabel) {
    const controls = editMode
      ? `<span class="edit-controls no-print">
          ${addLabel ? `<button type="button" class="mini-btn accent" data-action="add-item" data-section="${sectionKey}">+ ${escapeHtml(addLabel)}</button>` : ''}
          ${sectionKey === 'summary' || sectionKey === 'personal' ? `<button type="button" class="mini-btn accent" data-action="edit-section" data-section="${sectionKey}">Edit</button>` : ''}
         </span>`
      : '';
    return `
      <div class="section-bar">
        <h2 class="section-title">${escapeHtml(title)}</h2>
        ${controls}
      </div>
    `;
  }

  function buildCvHtml() {
    const p = state.profile || {};
    const settings = state.settings || {};
    const showPhoto = settings.showPhoto !== false && Boolean(p.photo);
    const showReferences = settings.showReferences !== false;

    const contactParts = [];
    if (p.location) contactParts.push(escapeHtml(p.location));
    if (p.phone) contactParts.push(escapeHtml(p.phone));
    if (p.email) {
      contactParts.push(`<a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a>`);
    }

    const linkParts = [];
    if (p.websiteLabel) {
      linkParts.push(`<a href="${escapeHtml(safeUrl(p.websiteUrl))}" target="_blank" rel="noopener">${escapeHtml(p.websiteLabel)}</a>`);
    }
    if (p.linkedinLabel) {
      linkParts.push(`<a href="${escapeHtml(safeUrl(p.linkedinUrl))}" target="_blank" rel="noopener">${escapeHtml(p.linkedinLabel)}</a>`);
    }
    if (p.githubLabel) {
      linkParts.push(`<a href="${escapeHtml(safeUrl(p.githubUrl))}" target="_blank" rel="noopener">${escapeHtml(p.githubLabel)}</a>`);
    }

    const headerEditBtn = editMode
      ? `<div class="edit-controls no-print" style="justify-content:center; margin-top:8px;">
           <button type="button" class="mini-btn accent" data-action="edit-section" data-section="profile">Edit Header &amp; Photo</button>
         </div>`
      : '';

    return `
      <section class="cv-header ${showPhoto ? '' : 'no-photo'}">
        <div class="cv-header-main">
          <h1 class="cv-name">${escapeHtml(p.name)}</h1>
          ${p.headline ? `<p class="cv-headline">${escapeHtml(p.headline)}</p>` : ''}
          <div class="cv-contact">
            <div>${contactParts.join(' | ')}</div>
            ${linkParts.length ? `<div>${linkParts.join(' | ')}</div>` : ''}
          </div>
          ${headerEditBtn}
        </div>
        ${showPhoto ? `
          <div class="cv-photo-wrap">
            <img class="cv-photo" src="${escapeHtml(safeUrl(p.photo))}" alt="${escapeHtml(p.name)}" />
          </div>
        ` : ''}
      </section>

      <section class="cv-section cv-summary">
        ${sectionHeader('Professional Summary', 'summary')}
        ${(state.summary || []).map((para) => `<p>${escapeHtml(para)}</p>`).join('')}
      </section>

      <section class="cv-section">
        ${sectionHeader('Core Technical Skills', 'skills', 'Add Skill Group')}
        <ul class="cv-list skill-list">
          ${(state.skills || []).map((sk, idx, arr) => `
            <li class="skill-item item-editable">
              <strong>${escapeHtml(sk.category)}:</strong> ${escapeHtml(sk.items)}
              ${itemButtons('skills', idx, arr.length)}
            </li>
          `).join('')}
        </ul>
      </section>

      <section class="cv-section">
        ${sectionHeader('Professional Experience', 'experience', 'Add Role')}
        ${(state.experience || []).map((job, idx, arr) => `
          <div class="exp-item item-editable">
            <div class="exp-header">
              <h3 class="exp-title">${escapeHtml(job.role)} | ${escapeHtml(job.company)} (${escapeHtml(job.period)})</h3>
              ${itemButtons('experience', idx, arr.length)}
            </div>
            <ul class="cv-list">
              ${(job.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
            </ul>
          </div>
        `).join('')}
      </section>

      <section class="cv-section">
        ${sectionHeader('Education', 'education', 'Add Education')}
        <ul class="cv-list">
          ${(state.education || []).map((ed, idx, arr) => `
            <li class="edu-item item-editable">
              <strong>${escapeHtml(ed.degree)}</strong>
              ${itemButtons('education', idx, arr.length)}
              <div class="edu-inst">${escapeHtml(ed.institution)}, ${escapeHtml(ed.period)}</div>
            </li>
          `).join('')}
        </ul>
      </section>

      <section class="cv-section">
        ${sectionHeader('Open-Source Contributions & Projects', 'projects', 'Add Project')}
        <ul class="cv-list">
          ${(state.projects || []).map((proj, idx, arr) => `
            <li class="item-editable">
              ${escapeHtml(proj)}
              ${itemButtons('projects', idx, arr.length)}
            </li>
          `).join('')}
        </ul>
      </section>

      <section class="cv-section">
        ${sectionHeader('Personal Information', 'personal')}
        <div class="personal-grid">
          <div class="personal-block">
            <p class="personal-sub">Languages:</p>
            <ul class="cv-list">
              ${((state.personal && state.personal.languages) || []).map((lang) => `<li>${escapeHtml(lang)}</li>`).join('')}
            </ul>
          </div>
          <div class="personal-block">
            <p class="personal-sub">Interests &amp; Hobbies:</p>
            <ul class="cv-list">
              ${((state.personal && state.personal.interests) || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
            </ul>
          </div>
        </div>
      </section>

      ${showReferences ? `
        <section class="cv-section">
          ${sectionHeader('References', 'references', 'Add Reference')}
          <table class="ref-table">
            <tbody>
              ${(state.references || []).map((ref, idx, arr) => `
                <tr>
                  <td class="ref-num">${idx + 1}.</td>
                  <td class="ref-name">${escapeHtml(ref.name)}</td>
                  <td>${escapeHtml(ref.title)}</td>
                  <td>${escapeHtml(ref.email)}</td>
                  <td>${escapeHtml(ref.phone)}${itemButtons('references', idx, arr.length)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </section>
      ` : ''}
    `;
  }

  function buildResumeHtml(forStaticExport = false) {
    const p = state.profile || {};
    const settings = state.settings || {};
    const showPhoto = settings.showPhoto !== false && Boolean(p.photo);
    const maxRoles = Number(settings.resumeMaxRoles ?? 4);
    const allJobs = state.experience || [];
    const selectedJobs = maxRoles > 0 ? allJobs.slice(0, maxRoles) : allJobs;
    const allowEdit = editMode && !forStaticExport;

    const contactItems = [];
    if (p.location) contactItems.push(`<span>${escapeHtml(p.location)}</span>`);
    if (p.phone) contactItems.push(`<span>${escapeHtml(p.phone)}</span>`);
    if (p.email) contactItems.push(`<a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a>`);
    if (p.websiteLabel) {
      contactItems.push(`<a href="${escapeHtml(safeUrl(p.websiteUrl))}" target="_blank" rel="noopener">${escapeHtml(p.websiteLabel)}</a>`);
    }
    if (p.linkedinLabel) {
      contactItems.push(`<a href="${escapeHtml(safeUrl(p.linkedinUrl))}" target="_blank" rel="noopener">${escapeHtml(p.linkedinLabel)}</a>`);
    }
    if (p.githubLabel) {
      contactItems.push(`<a href="${escapeHtml(safeUrl(p.githubUrl))}" target="_blank" rel="noopener">${escapeHtml(p.githubLabel)}</a>`);
    }

    const summaryText = (state.summary || []).join(' ');
    const languages = ((state.personal && state.personal.languages) || []).join(', ');

    const editSectionBtn = (section, label = 'Edit') =>
      allowEdit
        ? `<button type="button" class="mini-btn accent no-print" data-action="edit-section" data-section="${section}" style="float:right;">${label}</button>`
        : '';

    return `
      <header class="resume-header">
        <div class="resume-header-text">
          <h1 class="resume-name">${escapeHtml(p.name)}</h1>
          ${p.headline ? `<p class="resume-headline">${escapeHtml(p.headline)}</p>` : ''}
          <div class="resume-contact-line">${contactItems.join('')}</div>
          ${allowEdit ? `<div style="margin-top:6px;"><button type="button" class="mini-btn accent no-print" data-action="edit-section" data-section="profile">Edit Header &amp; Photo</button></div>` : ''}
        </div>
        ${showPhoto ? `
          <div class="cv-photo-wrap">
            <img class="resume-photo" src="${escapeHtml(safeUrl(p.photo))}" alt="${escapeHtml(p.name)}" />
          </div>
        ` : ''}
      </header>

      <section class="resume-section">
        <h2 class="resume-section-title">
          Executive Summary
          ${editSectionBtn('summary')}
        </h2>
        <p class="resume-summary-text">${escapeHtml(summaryText)}</p>
      </section>

      <section class="resume-section">
        <h2 class="resume-section-title">
          Technical Core
          ${allowEdit ? `<button type="button" class="mini-btn accent no-print" data-action="add-item" data-section="skills" style="float:right;">+ Add Skill</button>` : ''}
        </h2>
        <div class="resume-skills-grid">
          ${(state.skills || []).map((sk, idx, arr) => `
            <div class="resume-skill-card">
              <span class="resume-skill-cat">${escapeHtml(sk.category)}:</span> ${escapeHtml(sk.items)}
              ${allowEdit ? itemButtons('skills', idx, arr.length) : ''}
            </div>
          `).join('')}
        </div>
      </section>

      <section class="resume-section">
        <h2 class="resume-section-title">
          Professional Experience
          ${allowEdit ? `<button type="button" class="mini-btn accent no-print" data-action="add-item" data-section="experience" style="float:right;">+ Add Role</button>` : ''}
        </h2>
        ${selectedJobs.map((job, idx) => `
          <div class="resume-exp-item">
            <div class="resume-exp-top">
              <div>
                <span class="resume-exp-role">${escapeHtml(job.role)}</span>
                <span class="resume-exp-company"> · ${escapeHtml(job.company)}</span>
                ${allowEdit ? itemButtons('experience', idx, allJobs.length) : ''}
              </div>
              <span class="resume-exp-period">${escapeHtml(job.period)}</span>
            </div>
            <ul class="resume-bullets">
              ${(job.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
            </ul>
          </div>
        `).join('')}
      </section>

      <section class="resume-section">
        <div class="resume-two-col">
          <div>
            <h2 class="resume-section-title">
              Education
              ${allowEdit ? `<button type="button" class="mini-btn accent no-print" data-action="add-item" data-section="education" style="float:right;">+ Add</button>` : ''}
            </h2>
            ${(state.education || []).map((ed, idx, arr) => `
              <div class="resume-edu-item">
                <strong>${escapeHtml(ed.degree)}</strong>${allowEdit ? itemButtons('education', idx, arr.length) : ''}<br />
                <span>${escapeHtml(ed.institution)} (${escapeHtml(ed.period)})</span>
              </div>
            `).join('')}
            ${languages ? `<div class="resume-edu-item" style="margin-top:6px;"><strong>Languages:</strong> ${escapeHtml(languages)}</div>` : ''}
          </div>

          <div>
            <h2 class="resume-section-title">
              Open-Source &amp; Projects
              ${allowEdit ? `<button type="button" class="mini-btn accent no-print" data-action="add-item" data-section="projects" style="float:right;">+ Add</button>` : ''}
            </h2>
            <ul class="resume-bullets">
              ${(state.projects || []).map((proj, idx, arr) => `
                <li>
                  ${escapeHtml(proj)}
                  ${allowEdit ? itemButtons('projects', idx, arr.length) : ''}
                </li>
              `).join('')}
            </ul>
          </div>
        </div>
      </section>

      <div class="resume-footer-note">References available upon request.</div>
    `;
  }

  function buildStandaloneResumeDocument() {
    const p = state.profile || {};
    const title = p.name ? `${p.name} — Resume` : 'Resume';
    const compactClass = state.settings && state.settings.compactPrint ? ' class="compact-print"' : '';
    const innerHtml = buildResumeHtml(true);

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body${compactClass}>
  <div class="toolbar no-print">
    <div class="toolbar-inner">
      <div class="toolbar-left">
        <span class="mode-btn active" style="cursor:default;">Neat Resume</span>
        <a href="index.html" class="btn btn-ghost" style="text-decoration:none;">View Full CV</a>
      </div>
      <div class="toolbar-right">
        <button type="button" class="btn btn-primary" onclick="window.print()">Print / Save PDF</button>
      </div>
    </div>
  </div>
  <main class="page-wrapper">
    <article class="cv-sheet resume-mode" aria-label="Resume">
      ${innerHtml}
    </article>
  </main>
</body>
</html>
`;
  }

  function render() {
    try {
      if (!window.CV_DATA || !state.profile) {
        throw new Error('CV data (cv-data.js) did not load. Please check that docs/cv-data.js exists.');
      }
      const p = state.profile || {};
      const isResume = viewMode === 'resume';
      document.title = p.name ? `${p.name} — ${isResume ? 'Resume' : 'CV'}` : 'CV';
      cvRoot.innerHTML = isResume ? buildResumeHtml(false) : buildCvHtml();
      syncToolbar();
    } catch (err) {
      cvRoot.innerHTML = `
        <div class="render-error">
          <strong>Unable to render CV:</strong> ${escapeHtml(err.message)}
        </div>
      `;
    }
  }

  /* ---------- Modal Helpers ---------- */
  function openModal(title, bodyHtml, onCommit) {
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHtml;
    activeModalCommit = onCommit;
    modalBackdrop.classList.remove('hidden');
    const firstInput = modalBody.querySelector('input, textarea');
    if (firstInput) firstInput.focus();
  }

  function closeModal() {
    modalBackdrop.classList.add('hidden');
    modalBody.innerHTML = '';
    activeModalCommit = null;
  }

  modalClose.addEventListener('click', closeModal);
  modalCancel.addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modalBackdrop.classList.contains('hidden')) {
      closeModal();
    }
  });

  editorForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (activeModalCommit) {
      activeModalCommit(new FormData(editorForm));
    }
    closeModal();
    render();
  });

  /* ---------- Section & Item Editors ---------- */
  function editProfile() {
    const p = state.profile || {};
    openModal(
      'Edit Header & Photo',
      `
        <div class="field-group">
          <label for="f-name">Full Name</label>
          <input id="f-name" name="name" value="${escapeHtml(p.name)}" required />
        </div>
        <div class="field-group">
          <label for="f-headline">Professional Headline (shown on Resume &amp; CV)</label>
          <input id="f-headline" name="headline" value="${escapeHtml(p.headline || '')}" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="f-location">Location</label>
            <input id="f-location" name="location" value="${escapeHtml(p.location)}" />
          </div>
          <div class="field-group">
            <label for="f-phone">Phone</label>
            <input id="f-phone" name="phone" value="${escapeHtml(p.phone)}" />
          </div>
        </div>
        <div class="field-group">
          <label for="f-email">Email</label>
          <input id="f-email" name="email" type="email" value="${escapeHtml(p.email)}" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="f-weblabel">Website Label</label>
            <input id="f-weblabel" name="websiteLabel" value="${escapeHtml(p.websiteLabel)}" />
          </div>
          <div class="field-group">
            <label for="f-weburl">Website URL</label>
            <input id="f-weburl" name="websiteUrl" value="${escapeHtml(p.websiteUrl)}" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="f-lilabel">LinkedIn Label</label>
            <input id="f-lilabel" name="linkedinLabel" value="${escapeHtml(p.linkedinLabel)}" />
          </div>
          <div class="field-group">
            <label for="f-liurl">LinkedIn URL</label>
            <input id="f-liurl" name="linkedinUrl" value="${escapeHtml(p.linkedinUrl)}" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="f-ghlabel">GitHub Label</label>
            <input id="f-ghlabel" name="githubLabel" value="${escapeHtml(p.githubLabel || '')}" />
          </div>
          <div class="field-group">
            <label for="f-ghurl">GitHub URL</label>
            <input id="f-ghurl" name="githubUrl" value="${escapeHtml(p.githubUrl || '')}" />
          </div>
        </div>
        <div class="field-group">
          <label for="f-photo">Photo Path (relative to docs/)</label>
          <input id="f-photo" name="photo" value="${escapeHtml(p.photo)}" />
          ${localCmsAvailable ? `
            <div style="margin-top:8px;">
              <label for="f-photo-upload" style="display:inline-block; margin-bottom:4px;">Or upload new image to docs/img/:</label>
              <input id="f-photo-upload" type="file" accept="image/jpeg,image/png,image/webp" />
            </div>
          ` : ''}
        </div>
      `,
      (fd) => {
        state.profile = {
          name: fd.get('name').trim(),
          headline: fd.get('headline').trim(),
          location: fd.get('location').trim(),
          phone: fd.get('phone').trim(),
          email: fd.get('email').trim(),
          websiteLabel: fd.get('websiteLabel').trim(),
          websiteUrl: fd.get('websiteUrl').trim(),
          linkedinLabel: fd.get('linkedinLabel').trim(),
          linkedinUrl: fd.get('linkedinUrl').trim(),
          githubLabel: fd.get('githubLabel').trim(),
          githubUrl: fd.get('githubUrl').trim(),
          photo: fd.get('photo').trim()
        };
      }
    );

    const fileInput = document.getElementById('f-photo-upload');
    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const resp = await fetch('/api/upload-photo', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ filename: file.name, dataUrl: reader.result })
            });
            const res = await resp.json();
            if (!resp.ok || !res.ok) throw new Error(res.error || 'Upload failed');
            document.getElementById('f-photo').value = res.path;
            showToast(`Uploaded ${res.path}`);
          } catch (err) {
            showToast(`Photo upload error: ${err.message}`);
          }
        };
        reader.readAsDataURL(file);
      });
    }
  }

  function editSummary() {
    const joined = (state.summary || []).join('\n\n');
    openModal(
      'Edit Professional Summary',
      `
        <div class="field-group">
          <label for="f-summary">Summary Paragraphs</label>
          <textarea id="f-summary" name="summary" style="min-height:200px;">${escapeHtml(joined)}</textarea>
          <p class="field-hint">Separate paragraphs with a blank line.</p>
        </div>
      `,
      (fd) => {
        state.summary = fd
          .get('summary')
          .split(/\n\s*\n/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
    );
  }

  function editPersonal() {
    const pers = state.personal || { languages: [], interests: [] };
    openModal(
      'Edit Personal Information',
      `
        <div class="field-row">
          <div class="field-group">
            <label for="f-langs">Languages (one per line)</label>
            <textarea id="f-langs" name="languages">${escapeHtml((pers.languages || []).join('\n'))}</textarea>
          </div>
          <div class="field-group">
            <label for="f-ints">Interests &amp; Hobbies (one per line)</label>
            <textarea id="f-ints" name="interests">${escapeHtml((pers.interests || []).join('\n'))}</textarea>
          </div>
        </div>
      `,
      (fd) => {
        const toList = (val) => val.split('\n').map((s) => s.trim()).filter(Boolean);
        state.personal = {
          languages: toList(fd.get('languages')),
          interests: toList(fd.get('interests'))
        };
      }
    );
  }

  function editSkill(index) {
    const isNew = index === null;
    const item = isNew ? { category: '', items: '' } : state.skills[index];
    openModal(
      isNew ? 'Add Skill Category' : 'Edit Skill Category',
      `
        <div class="field-group">
          <label for="f-cat">Category</label>
          <input id="f-cat" name="category" value="${escapeHtml(item.category)}" required />
        </div>
        <div class="field-group">
          <label for="f-items">Skills</label>
          <textarea id="f-items" name="items" required>${escapeHtml(item.items)}</textarea>
        </div>
      `,
      (fd) => {
        const updated = {
          category: fd.get('category').trim(),
          items: fd.get('items').trim()
        };
        if (isNew) state.skills.push(updated);
        else state.skills[index] = updated;
      }
    );
  }

  function editExperience(index) {
    const isNew = index === null;
    const item = isNew ? { role: '', company: '', period: '', bullets: [] } : state.experience[index];
    openModal(
      isNew ? 'Add Professional Experience' : 'Edit Professional Experience',
      `
        <div class="field-group">
          <label for="f-role">Role / Title</label>
          <input id="f-role" name="role" value="${escapeHtml(item.role)}" required />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="f-comp">Company</label>
            <input id="f-comp" name="company" value="${escapeHtml(item.company)}" required />
          </div>
          <div class="field-group">
            <label for="f-period">Period</label>
            <input id="f-period" name="period" value="${escapeHtml(item.period)}" placeholder="e.g. Feb 2024 – Present" required />
          </div>
        </div>
        <div class="field-group">
          <label for="f-bullets">Highlights / Bullet Points (one per line)</label>
          <textarea id="f-bullets" name="bullets" style="min-height:140px;">${escapeHtml((item.bullets || []).join('\n'))}</textarea>
        </div>
      `,
      (fd) => {
        const updated = {
          role: fd.get('role').trim(),
          company: fd.get('company').trim(),
          period: fd.get('period').trim(),
          bullets: fd.get('bullets').split('\n').map((s) => s.trim()).filter(Boolean)
        };
        if (isNew) state.experience.unshift(updated);
        else state.experience[index] = updated;
      }
    );
  }

  function editEducation(index) {
    const isNew = index === null;
    const item = isNew ? { degree: '', institution: '', period: '' } : state.education[index];
    openModal(
      isNew ? 'Add Education' : 'Edit Education',
      `
        <div class="field-group">
          <label for="f-deg">Qualification / Program</label>
          <input id="f-deg" name="degree" value="${escapeHtml(item.degree)}" required />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="f-inst">Institution</label>
            <input id="f-inst" name="institution" value="${escapeHtml(item.institution)}" required />
          </div>
          <div class="field-group">
            <label for="f-eperiod">Period</label>
            <input id="f-eperiod" name="period" value="${escapeHtml(item.period)}" required />
          </div>
        </div>
      `,
      (fd) => {
        const updated = {
          degree: fd.get('degree').trim(),
          institution: fd.get('institution').trim(),
          period: fd.get('period').trim()
        };
        if (isNew) state.education.push(updated);
        else state.education[index] = updated;
      }
    );
  }

  function editProject(index) {
    const isNew = index === null;
    const item = isNew ? '' : state.projects[index];
    openModal(
      isNew ? 'Add Open-Source Contribution / Project' : 'Edit Project',
      `
        <div class="field-group">
          <label for="f-proj">Description</label>
          <textarea id="f-proj" name="project" required>${escapeHtml(item)}</textarea>
        </div>
      `,
      (fd) => {
        const val = fd.get('project').trim();
        if (isNew) state.projects.push(val);
        else state.projects[index] = val;
      }
    );
  }

  function editReference(index) {
    const isNew = index === null;
    const item = isNew ? { name: '', title: '', email: '', phone: '' } : state.references[index];
    openModal(
      isNew ? 'Add Reference' : 'Edit Reference',
      `
        <div class="field-row">
          <div class="field-group">
            <label for="f-rname">Name</label>
            <input id="f-rname" name="name" value="${escapeHtml(item.name)}" required />
          </div>
          <div class="field-group">
            <label for="f-rtitle">Role / Organization</label>
            <input id="f-rtitle" name="title" value="${escapeHtml(item.title)}" required />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="f-remail">Email</label>
            <input id="f-remail" name="email" value="${escapeHtml(item.email)}" />
          </div>
          <div class="field-group">
            <label for="f-rphone">Phone</label>
            <input id="f-rphone" name="phone" value="${escapeHtml(item.phone)}" />
          </div>
        </div>
      `,
      (fd) => {
        const updated = {
          name: fd.get('name').trim(),
          title: fd.get('title').trim(),
          email: fd.get('email').trim(),
          phone: fd.get('phone').trim()
        };
        if (isNew) state.references.push(updated);
        else state.references[index] = updated;
      }
    );
  }

  function openItemEditor(section, index) {
    switch (section) {
      case 'skills': return editSkill(index);
      case 'experience': return editExperience(index);
      case 'education': return editEducation(index);
      case 'projects': return editProject(index);
      case 'references': return editReference(index);
    }
  }

  /* ---------- CV Click Delegation ---------- */
  cvRoot.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;

    const action = btn.dataset.action;
    const section = btn.dataset.section;
    const index = btn.dataset.index !== undefined ? Number(btn.dataset.index) : null;

    if (action === 'edit-section') {
      if (section === 'profile') editProfile();
      else if (section === 'summary') editSummary();
      else if (section === 'personal') editPersonal();
      return;
    }

    if (action === 'add-item') {
      openItemEditor(section, null);
      return;
    }

    if (action === 'edit-item') {
      openItemEditor(section, index);
      return;
    }

    const list = state[section];
    if (!Array.isArray(list)) return;

    if (action === 'delete-item') {
      if (confirm('Delete this item?')) {
        list.splice(index, 1);
        render();
      }
    } else if (action === 'move-up' && index > 0) {
      [list[index - 1], list[index]] = [list[index], list[index - 1]];
      render();
    } else if (action === 'move-down' && index < list.length - 1) {
      [list[index], list[index + 1]] = [list[index + 1], list[index]];
      render();
    }
  });

  /* ---------- Toolbar Actions ---------- */
  btnModeCv.addEventListener('click', () => {
    viewMode = 'cv';
    render();
  });

  btnModeResume.addEventListener('click', () => {
    viewMode = 'resume';
    render();
  });

  togglePhoto.addEventListener('change', () => {
    state.settings = state.settings || {};
    state.settings.showPhoto = togglePhoto.checked;
    render();
  });

  toggleReferences.addEventListener('change', () => {
    state.settings = state.settings || {};
    state.settings.showReferences = toggleReferences.checked;
    render();
  });

  toggleCompact.addEventListener('change', () => {
    state.settings = state.settings || {};
    state.settings.compactPrint = toggleCompact.checked;
    syncToolbar();
  });

  selectResumeRoles.addEventListener('change', () => {
    state.settings = state.settings || {};
    state.settings.resumeMaxRoles = Number(selectResumeRoles.value);
    render();
  });

  btnToggleEdit.addEventListener('click', () => {
    editMode = !editMode;
    render();
  });

  btnPrint.addEventListener('click', () => {
    window.print();
  });

  btnDiscard.addEventListener('click', () => {
    if (!confirm('Discard all unsaved changes?')) return;
    state = deepClone(JSON.parse(savedSnapshot));
    render();
    showToast('Changes discarded.');
  });

  btnExportJson.addEventListener('click', () => {
    downloadText('cv-data.json', JSON.stringify(state, null, 2) + '\n', 'application/json');
    showToast('Exported cv-data.json');
  });

  btnGenerateResume.addEventListener('click', async () => {
    const resumeDoc = buildStandaloneResumeDocument();
    if (localCmsAvailable) {
      try {
        const resp = await fetch('/api/save-resume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ html: resumeDoc })
        });
        const res = await resp.json();
        if (!resp.ok || !res.ok) throw new Error(res.error || 'Resume save failed');
        showToast('Generated docs/resume.html — ready to view or git push!');
        return;
      } catch (err) {
        showToast(`Failed to save docs/resume.html: ${err.message}`);
        return;
      }
    }

    downloadText('resume.html', resumeDoc, 'text/html');
    showToast('Downloaded standalone resume.html!');
  });

  function buildCvDataJs() {
    return `window.CV_DATA = ${JSON.stringify(state, null, 2)};\n`;
  }

  function downloadText(filename, content, mime = 'text/javascript') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  btnSave.addEventListener('click', async () => {
    if (localCmsAvailable) {
      try {
        const resp = await fetch('/api/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state)
        });
        const res = await resp.json();
        if (!resp.ok || !res.ok) throw new Error(res.error || 'Save failed');

        // Also keep docs/resume.html automatically in sync when saving locally!
        await fetch('/api/save-resume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ html: buildStandaloneResumeDocument() })
        });

        savedSnapshot = JSON.stringify(state);
        syncToolbar();
        showToast('Saved docs/cv-data.js & docs/resume.html — ready to git push!');
        return;
      } catch (err) {
        showToast(`Local save failed: ${err.message}`);
        return;
      }
    }

    const content = buildCvDataJs();
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: 'cv-data.js',
          types: [{ description: 'JavaScript Data File', accept: { 'text/javascript': ['.js'] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        savedSnapshot = JSON.stringify(state);
        syncToolbar();
        showToast('Saved cv-data.js!');
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }

    downloadText('cv-data.js', content);
    savedSnapshot = JSON.stringify(state);
    syncToolbar();
    showToast('Downloaded cv-data.js — replace docs/cv-data.js and push!');
  });

  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  /* ---------- Init ---------- */
  async function checkLocalCms() {
    if (!window.location.protocol.startsWith('http') || !isLocalEnvironment()) {
      return;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 1500) : null;
    try {
      const resp = await fetch('/api/health', {
        cache: 'no-store',
        signal: controller ? controller.signal : undefined
      });
      if (resp.ok) {
        const data = await resp.json();
        localCmsAvailable = Boolean(data && data.ok);
      }
    } catch (_) {
      localCmsAvailable = false;
    } finally {
      if (timer) clearTimeout(timer);
      syncToolbar();
    }
  }

  function init() {
    const local = isLocalEnvironment();
    btnToggleEdit.classList.toggle('hidden', !local);

    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'resume') {
      viewMode = 'resume';
    }
    if (local && params.get('edit') === '1') {
      editMode = true;
    }

    // Render synchronously immediately so the page never stays blank while probing /api/health
    render();
    checkLocalCms();
  }

  init();
})();
