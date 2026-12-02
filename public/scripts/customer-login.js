(() => {
  const form = document.querySelector('#auth-form');
  const message = document.querySelector('#form-message');
  const signInTab = document.querySelector('#signin-tab');
  const signUpTab = document.querySelector('#signup-tab');
  const nameWrap = document.querySelector('#name-wrap');
  const submit = document.querySelector('#submit-button');
  let mode = 'signin';
  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.replace(/^#/, ''));
  const resetToken = query.get('token') || fragment.get('token');
  if (fragment.has('token')) history.replaceState(null, '', `${location.pathname}${location.search}`);
  const send = async (path, body) => {
    const response = await fetch(`/api/customer-auth/${path}`, {method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json', accept: 'application/json'}, body: JSON.stringify(body)});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || 'We could not complete that request. Please try again.');
    return data;
  };
  function setMode(next) {
    mode = next;
    nameWrap.hidden = next !== 'signup';
    form.elements.name.required = next === 'signup';
    form.elements.password.autocomplete = next === 'signup' ? 'new-password' : 'current-password';
    submit.textContent = next === 'signup' ? 'Create account' : 'Sign in';
    signInTab.setAttribute('aria-selected', String(next === 'signin'));
    signUpTab.setAttribute('aria-selected', String(next === 'signup'));
    form.setAttribute('aria-labelledby', next === 'signup' ? signUpTab.id : signInTab.id);
    message.textContent = '';
  }
  setMode('signin');
  signInTab.addEventListener('click', () => setMode('signin'));
  signUpTab.addEventListener('click', () => setMode('signup'));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    message.textContent = 'Please wait…';
    const body = {email: form.elements.email.value.trim(), password: form.elements.password.value};
    try {
      if (mode === 'signup') {
        body.name = form.elements.name.value.trim();
        body.callbackURL = `${location.origin}/customer/`;
        await send('sign-up/email', body);
        message.textContent = 'If the account can be created, we’ll send a verification link to that address. Verify it before signing in.';
      } else if (mode === 'reset') {
        await send('reset-password', {newPassword: body.password, token: resetToken});
        message.textContent = 'Password updated. You can now sign in with your new password.';
        form.reset();
        setTimeout(() => location.replace('/customer/login/'), 1200);
      } else {
        const result = await send('sign-in/email', {email: body.email, password: body.password});
        if (result.token || result.user) location.assign('/customer/');
        else message.textContent = 'Sign-in could not be confirmed. Check your email verification and try again.';
      }
    } catch (error) {
      message.textContent = error.message;
    } finally { submit.disabled = false; }
  });
  document.querySelector('#forgot-button').addEventListener('click', async () => {
    const email = form.elements.email.value.trim();
    if (!email) { message.textContent = 'Enter your email address first.'; form.elements.email.focus(); return; }
    message.textContent = 'Please wait…';
    try {
      await send('request-password-reset', {email, redirectTo: `${location.origin}/customer/login/`});
      message.textContent = 'If an account is eligible, password recovery instructions will be sent shortly.';
    } catch {
      message.textContent = 'If an account is eligible, password recovery instructions will be sent shortly.';
    }
  });
  if (resetToken) {
    mode = 'reset';
    document.querySelector('#auth-title').textContent = 'Choose a new password.';
    document.querySelector('.auth-tabs').hidden = true;
    document.querySelector('#email-wrap').hidden = true;
    form.elements.email.required = false;
    document.querySelector('#password-label').childNodes[0].textContent = 'New password';
    form.elements.password.autocomplete = 'new-password';
    document.querySelector('#forgot-button').hidden = true;
    submit.textContent = 'Reset password';
  }
})();
