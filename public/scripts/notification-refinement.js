(() => {
  const style = document.createElement('style');
  style.textContent = '.notification-bell{border-color:#ffea00!important;background:#101114!important;color:#ffea00!important;display:grid!important;place-items:center}.notification-bell svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.notification-bell.has-unread svg{animation:wll-bell-nudge .45s ease}@keyframes wll-bell-nudge{0%,100%{transform:rotate(0)}35%{transform:rotate(-10deg)}70%{transform:rotate(10deg)}}@media(prefers-reduced-motion:reduce){.notification-bell svg{animation:none!important}}';
  document.head.append(style);
})();
