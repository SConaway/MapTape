// Redirect this hostname to https. Other hosts (workers.dev, local dev) are left alone.
const HTTPS_HOST = 'maptape.stevenconaway.me';

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol === 'http:' && url.hostname === HTTPS_HOST) {
      url.protocol = 'https:';
      return Response.redirect(url.href, 301);
    }
    return env.ASSETS.fetch(request);
  },
};
