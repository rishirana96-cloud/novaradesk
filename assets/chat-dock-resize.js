/* Resizing is local to each docked chat and never changes the ticket. */
(function (root) {
  const SIZE_KEY = 'novaradesk_chat_size_v1';
  function clampSize(width, height, viewport, hostLeft = 0) {
    const maxWidth = Math.max(120, Math.min(640, viewport.width - Math.max(8, hostLeft) - 24));
    const maxHeight = Math.max(100, viewport.height - 110);
    const number = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
    return {
      width: Math.round(Math.max(Math.min(280, maxWidth), Math.min(maxWidth, number(width, 340)))),
      height: Math.round(Math.max(Math.min(280, maxHeight), Math.min(maxHeight, number(height, 480))))
    };
  }
  function attach(node, host, storage) {
    const handle = document.createElement('button');
    handle.type = 'button'; handle.className = 'dock-resize-handle';
    handle.setAttribute('aria-label', 'Resize chat window');
    handle.title = 'Drag to resize · Arrow keys to adjust · Double-click to reset';
    handle.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 11V3h8M6 11V6h5"/></svg>';
    const status = document.createElement('span');
    status.className = 'dock-resize-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    node.append(handle, status);
    let dragging = null, size = null;
    function launcher() {
      const heights = [...host.querySelectorAll('.dock-chat:not(.collapsed):not([hidden])')].map(box => box.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--dock-launcher-bottom', Math.max(0, ...heights) + 24 + 'px');
    }
    function apply(width, height, save = false) {
      const atBottom = node.querySelector('.dock-thread');
      const follow = atBottom && atBottom.scrollHeight - atBottom.scrollTop - atBottom.clientHeight < 45;
      size = clampSize(width, height, {width:innerWidth, height:innerHeight}, host.getBoundingClientRect().left);
      node.style.setProperty('--dock-user-width', size.width + 'px');
      node.style.setProperty('--dock-user-height', size.height + 'px');
      if (follow) atBottom.scrollTop = atBottom.scrollHeight;
      if (save) { try { storage?.setItem(SIZE_KEY, JSON.stringify(size)); } catch {} }
      launcher();
    }
    function announce() { if (size) status.textContent = 'Chat window: ' + size.width + ' by ' + size.height + ' pixels.'; }
    try { const saved = JSON.parse(storage?.getItem(SIZE_KEY) || 'null'); if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)) apply(saved.width, saved.height); } catch {}
    handle.addEventListener('pointerdown', event => {
      if (node.classList.contains('collapsed') || event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      const rect = node.getBoundingClientRect();
      dragging = {id:event.pointerId, x:event.clientX, y:event.clientY, width:rect.width, height:rect.height};
      handle.setPointerCapture(event.pointerId); node.classList.add('dock-resizing');
    });
    handle.addEventListener('pointermove', event => {
      if (!dragging || event.pointerId !== dragging.id) return;
      apply(dragging.width + dragging.x - event.clientX, dragging.height + dragging.y - event.clientY);
    });
    function finish(event) {
      if (!dragging || event.pointerId !== dragging.id) return;
      dragging = null; node.classList.remove('dock-resizing');
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      if (size) apply(size.width, size.height, true);
      announce();
    }
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      const rect = node.getBoundingClientRect(), step = event.shiftKey ? 20 : 10;
      apply(rect.width + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), rect.height + (event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0), true);
      announce();
    });
    handle.addEventListener('dblclick', event => {
      event.preventDefault(); size = null;
      node.style.removeProperty('--dock-user-width'); node.style.removeProperty('--dock-user-height');
      try { storage?.removeItem(SIZE_KEY); } catch {}
      status.textContent = 'Default chat size restored.'; launcher();
    });
    const onResize = () => { if (size) apply(size.width, size.height); else launcher(); };
    window.addEventListener('resize', onResize);
    const observer = new ResizeObserver(launcher); observer.observe(node);
    return () => { observer.disconnect(); window.removeEventListener('resize', onResize); requestAnimationFrame(launcher); };
  }
  const api = {clampSize, attach};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NovaraDockResize = api;
})(typeof window === 'undefined' ? {} : window);
