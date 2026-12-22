/** Pages that open with the reveal. Restaurants' own guest pages and the station screens never do. */
const PAGES = "^/(login|signup|forgot-password|staff-login(/[^/]+)?|me|dashboard(/[^/]+)?)/?$";

/**
 * Runs while the HTML is still arriving, so the reveal is up before the first
 * paint. The page loads underneath as usual; nothing waits for the video.
 */
const SCRIPT = `(function(box){
  var root = document.documentElement, path = location.pathname, key = "dinezoq_intro", done = false;
  try {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (path !== "/" && (!new RegExp(${JSON.stringify(PAGES)}).test(path) || sessionStorage.getItem(key))) return;
    sessionStorage.setItem(key, "1");
  } catch (e) { return; }
  var video = box.querySelector("video");
  function end() {
    if (done) return;
    done = true;
    removeEventListener("keydown", end);
    root.setAttribute("data-intro", "leave");
    setTimeout(function () { root.removeAttribute("data-intro"); video.removeAttribute("src"); video.load(); }, 500);
  }
  root.setAttribute("data-intro", "play");
  video.muted = true;
  video.onended = video.onerror = box.onclick = end;
  addEventListener("keydown", end);
  video.src = "/video/dinezoq-reveal.mp4";
  var playing = video.play();
  if (playing) playing.catch(end);
  setTimeout(function () { if (!video.currentTime) end(); }, 2000);
  setTimeout(end, 6000);
})(document.currentScript.parentNode)`;

/**
 * The Dinezoq logo reveal, full screen when the site opens: every time on the
 * landing page, once per tab elsewhere. A click or key skips it. It stays out of
 * the way with reduced motion, without JavaScript, or when the video can't play.
 */
export function LogoIntro() {
  return (
    <div
      className="logo-intro"
      aria-hidden="true"
      suppressHydrationWarning
      dangerouslySetInnerHTML={{
        __html: `<video muted playsinline disablepictureinpicture preload="none" width="1280" height="720"></video><script>${SCRIPT}</script>`,
      }}
    />
  );
}
