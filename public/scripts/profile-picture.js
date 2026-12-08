(() => {
  const esc = value => String(value ?? '');
  let anchor = document.querySelector('.profile-avatar, #top-initials, #worker-mark');
  const kind = anchor?.matches('.profile-avatar') ? 'ceo' : anchor?.id === 'top-initials' ? 'admin' : anchor?.id === 'worker-mark' ? 'staff' : document.querySelector('.vendor-shell') ? 'vendor' : document.querySelector('.portal-page') ? 'customer' : null;
  if (!kind) return;
  if (!anchor) { anchor = document.createElement('span'); anchor.className = 'profile-avatar profile-picture-anchor'; anchor.dataset.initials = kind === 'vendor' ? 'VP' : 'CU'; anchor.textContent = anchor.dataset.initials; (document.querySelector('.vendor-top, .portal-header') || document.body).append(anchor); }
  const endpoint = `/api/${kind === 'ceo' ? 'ceo' : kind === 'admin' ? 'admin' : kind === 'staff' ? 'staff' : kind}/profile/image`;
  const editor = document.createElement('details'); editor.className = 'profile-picture-editor';
  const summary = document.createElement('summary'); summary.textContent = 'Profile photograph'; editor.append(summary);
  const body = document.createElement('div'); body.className = 'profile-picture-editor-body';
  const preview = document.createElement('img'); preview.className = 'profile-picture-preview'; preview.alt = 'Selected profile photograph'; preview.hidden = true;
  const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp'; file.setAttribute('aria-label', 'Choose profile photograph');
  const x = document.createElement('input'); x.type = 'range'; x.min = '0'; x.max = '100'; x.value = '50'; x.setAttribute('aria-label', 'Adjust horizontal crop');
  const y = document.createElement('input'); y.type = 'range'; y.min = '0'; y.max = '100'; y.value = '50'; y.setAttribute('aria-label', 'Adjust vertical crop');
  const save = document.createElement('button'); save.type = 'button'; save.className = 'profile-picture-save'; save.textContent = 'Save photograph';
  const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'profile-picture-remove'; remove.textContent = 'Remove photograph';
  const message = document.createElement('p'); message.className = 'profile-picture-message'; message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
  body.append(preview, file, document.createTextNode('Horizontal crop'), x, document.createTextNode('Vertical crop'), y, save, remove, message); editor.append(body);
  (anchor.closest('header') || anchor.parentElement || document.body).append(editor);
  let objectUrl = null;
  const applyPreview = () => { preview.style.objectPosition = `${x.value}% ${y.value}%`; if (anchor.tagName === 'IMG') { anchor.style.objectPosition = preview.style.objectPosition; } else if (anchor.querySelector('img')) anchor.querySelector('img').style.objectPosition = preview.style.objectPosition; };
  const applyPhoto = url => { if (!url) return; if (anchor.tagName === 'IMG') { anchor.src = url; anchor.alt = 'Profile photograph'; } else { const image = document.createElement('img'); image.src = url; image.alt = 'Profile photograph'; image.className = 'profile-avatar-image'; anchor.replaceChildren(image); } applyPreview(); };
  const load = async () => { try { const response = await fetch(endpoint, {credentials:'same-origin',cache:'no-store'}); const body = await response.json(); if (body.profileImage?.imageUrl) { applyPhoto(body.profileImage.imageUrl); x.value = body.profileImage.focalX ?? 50; y.value = body.profileImage.focalY ?? 50; applyPreview(); } } catch { /* Profile editing remains available when the protected API is online. */ } };
  file.addEventListener('change', () => { const selected = file.files?.[0]; if (!selected) return; if (objectUrl) URL.revokeObjectURL(objectUrl); objectUrl = URL.createObjectURL(selected); preview.src = objectUrl; preview.hidden = false; applyPreview(); message.textContent = 'Preview ready. Adjust the crop, then save.'; });
  x.addEventListener('input', applyPreview); y.addEventListener('input', applyPreview);
  save.addEventListener('click', async () => { const selected = file.files?.[0]; if (!selected) { message.textContent = 'Choose a photograph first.'; return; } const form = new FormData(); form.append('photo', selected); form.append('focalX', x.value); form.append('focalY', y.value); save.disabled = true; try { const response = await fetch(endpoint, {method:'POST',body:form,credentials:'same-origin',headers:{Accept:'application/json'}}); const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.message || 'Photograph could not be saved.'); if (result.profileImage?.imageUrl) applyPhoto(`${result.profileImage.imageUrl}?v=${encodeURIComponent(result.profileImage.updatedAt || Date.now())}`); message.textContent = 'Photograph saved securely.'; } catch (error) { message.textContent = error.message; } finally { save.disabled = false; } });
  remove.addEventListener('click', async () => { remove.disabled = true; try { const response = await fetch(endpoint, {method:'DELETE',credentials:'same-origin',headers:{Accept:'application/json'}}); const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.message || 'Photograph could not be removed.'); if (anchor.tagName === 'IMG') { anchor.src = anchor.dataset.defaultSrc || '/assets/logo-mark.png'; anchor.alt = 'WilliamsLarry Logistics logo'; } else { anchor.textContent = anchor.dataset.initials || 'WL'; } preview.hidden = true; file.value = ''; message.textContent = 'Photograph removed. Your initials are shown again.'; } catch (error) { message.textContent = error.message; } finally { remove.disabled = false; } });
  load();
})();
