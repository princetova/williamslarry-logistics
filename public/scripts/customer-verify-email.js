(() => {
  const query = new URLSearchParams(location.search);
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  const token = params.get('token');
  if (params.has('token')) history.replaceState(null, '', location.pathname + location.search);
  const button = document.querySelector('#verify-button');
  const message = document.querySelector('#verify-message');
  if (query.get('error') === 'INVALID_TOKEN') {
    button.hidden = true;
    message.textContent = 'This verification link is invalid, expired, or already used. Request a new verification email from the sign-in page.';
    return;
  }
  if (!token) {
    button.disabled = true;
    message.textContent = 'This verification link is incomplete. Request a fresh link from the sign-in page.';
    return;
  }
  button.addEventListener('click', () => {
    button.disabled = true;
    message.textContent = 'Confirming your email…';
    const url = new URL('/api/customer-auth/verify-email', location.origin);
    url.searchParams.set('token', token);
    url.searchParams.set('callbackURL', `${location.origin}/customer/`);
    location.assign(url.href);
  });
})();
