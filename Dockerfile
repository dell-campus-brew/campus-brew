# ---- Campus Brew website -------------------------------------------------
# The site is one static HTML file, so the image is just nginx plus that file.
# Small, fast to build, and safe to run anywhere Docker runs.
FROM nginx:1.27-alpine

LABEL org.opencontainers.image.title="Campus Brew" \
      org.opencontainers.image.description="Campus Brew online pre-order website" \
      org.opencontainers.image.source="https://github.com/YOUR-USERNAME/campus-brew"

# Our server settings (gzip, cache headers, security headers)
COPY nginx.conf /etc/nginx/conf.d/default.conf

# The website itself
COPY index.html /usr/share/nginx/html/index.html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
