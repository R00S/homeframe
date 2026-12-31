// Anyone's own account (#385, api/pages.py `account_page`): a new password
// and signing out. The words a script says are in the page's language when the
// server puts them in `data-words` (api/pages.py `said`); the English is here.
var words = {};
try { words = JSON.parse(document.documentElement.getAttribute('data-words') || '{}') || {}; } catch (e) { words = {}; }
function t(key, english) { return words[key] || english; }

var form = document.getElementById('f');
var err = document.getElementById('err');
var ok = document.getElementById('ok');
var go = document.getElementById('go');
var label = go.textContent;

function csrf() {
  var found = document.cookie.split('; ').filter(function (part) { return part.indexOf('hadash_csrf=') === 0; })[0];
  return found ? decodeURIComponent(found.slice('hadash_csrf='.length)) : '';
}

function fail(message) {
  ok.hidden = true;
  err.textContent = message;
  err.hidden = false;
  go.disabled = false;
  go.textContent = label;
}

form.addEventListener('submit', function (event) {
  event.preventDefault();
  var p0 = document.getElementById('p0').value;
  var p1 = document.getElementById('p1').value;
  var p2 = document.getElementById('p2').value;
  if (p1.length < 12) { fail(t('acct_short', 'Use at least 12 characters.')); return; }
  if (p1 !== p2) { fail(t('acct_mismatch', 'The two new passwords don’t match.')); return; }
  err.hidden = true;
  go.disabled = true;
  fetch('/api/auth/password', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
    body: JSON.stringify({ current_password: p0, new_password: p1 })
  }).then(function (response) {
    if (response.ok) {
      form.reset();
      go.disabled = false;
      ok.textContent = t('acct_changed', 'Password changed. Your other devices are signed out.');
      ok.hidden = false;
      return null;
    }
    return response.json().catch(function () { return {}; }).then(function () {
      fail(response.status === 403
        ? t('acct_wrong', 'That isn’t your current password.')
        : t('acct_failed', 'That password wasn’t accepted. Try another.'));
    });
  }).catch(function () {
    fail(t('acct_offline', 'Couldn’t reach Homeframe. Try again.'));
  });
});

document.getElementById('out').addEventListener('click', function () {
  fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-CSRF-Token': csrf() }
  }).then(function (response) {
    return response.json().catch(function () { return {}; });
  }).then(function (body) {
    // A sign-in through a proxy or a provider ends there too (auth/router.py `_signed_out`).
    location.assign(body && typeof body.redirect === 'string' ? body.redirect : '/login');
  }, function () { location.assign('/login'); });
});
