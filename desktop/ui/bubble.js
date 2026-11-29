const card = document.getElementById('bubble'), text = document.getElementById('text');
function measure() { window.bubble.resized(Math.ceil(card.getBoundingClientRect().height + 20)); }
window.bubble.onUpdate(value => {
  text.textContent = value.text;
  text.style.setProperty('--subtitle-lines', String(value.maxLines ?? 3));
  document.body.dataset.side = value.side;
  card.style.fontSize = value.fontSize + 'px';
  text.style.maxHeight = Math.max(24, value.maxHeight - 38) + 'px';
  card.classList.toggle('visible', Boolean(value.text));
  requestAnimationFrame(measure);
});
new ResizeObserver(measure).observe(card);
