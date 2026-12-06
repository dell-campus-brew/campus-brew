# Campus Brew — online pre-order website

A single-page website for Campus Brew (SOCA Building, second floor), where students
order ahead and pick up without queueing.

Everything the site needs is in **index.html** — one file with the HTML, CSS and
JavaScript inline. No build step, no dependencies, no server needed.

## Features

- Browse the menu, filter by category, add items to a cart
- Choose a pickup slot (15-minute slots, 9:00 am - 5:00 pm, limited places per slot)
- Place an order and get an order code
- "Track my order" panel that shows the order moving from New -> Preparing -> Ready
- Staff dashboard (footer link, or add `#admin` to the address; PIN **4747**)
  - Live order queue, advance an order's status
  - Mark menu items sold out / available again
  - Filter orders by status, clear collected orders

## How to publish it on GitHub Pages

### 1. Create the repository

1. Sign in at https://github.com (create a free account if you don't have one).
2. Click **+** (top right) -> **New repository**.
3. Name it `campus-brew` (or anything you like).
4. Set it to **Public** (GitHub Pages needs a public repository on the free plan).
5. Do **not** tick "Add a README file" — you already have one.
6. Click **Create repository**.

### 2a. Upload it with clicks (no commands)

1. On the new repo page click **uploading an existing file**.
2. Drag in `index.html` and `README.md` from this folder.
3. Click **Commit changes**.

### 2b. Or upload it with Git (this is the part your teacher cares about)

Install Git, then in this folder run:

```bash
git init
git add index.html README.md
git commit -m "Campus Brew website: menu, pickup slots, order tracking, staff dashboard"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/campus-brew.git
git push -u origin main
```

Replace `YOUR-USERNAME` with your GitHub username. Git will ask you to sign in
(or use a personal access token as the password).

### 3. Turn on GitHub Pages

1. In the repo, open **Settings** -> **Pages**.
2. Under "Build and deployment", set **Source** to **Deploy from a branch**.
3. Branch: **main**, folder: **/ (root)**. Click **Save**.
4. Wait about a minute, then reload the page. The address appears at the top.

Your live link will look like:

```
https://YOUR-USERNAME.github.io/campus-brew/
```

## Notes worth knowing

- Orders, sold-out items and the tracker are stored in the visitor's own browser
  (localStorage). They are not shared between devices — a real cafe would need a
  server and database for that. This is the main limitation to explain if you are
  asked about the architecture.
- The staff PIN is written in the page source, so it is a demo gate, not real
  security.
- Want your own address like `campusbrew.pk` instead of `github.io`? Buy a domain,
  then add it under Settings -> Pages -> Custom domain.

---

## Running it with Docker

```bash
docker build -t campus-brew .
docker run -d --name campus-brew -p 8080:80 campus-brew
```

Open http://localhost:8080

Or with Docker Compose:

```bash
docker compose up --build
```

What the image is doing:

| File | Purpose |
|------|---------|
| `Dockerfile` | Builds an `nginx:alpine` image containing only `index.html` and our config |
| `nginx.conf` | Serves the page with gzip, sensible cache headers and security headers |
| `docker-compose.yml` | One-command local run on port 8080 |
| `.dockerignore` | Keeps `.git`, the zip and docs out of the image so it stays tiny |

Useful commands for a demo:

```bash
docker images campus-brew          # the built image and its size
docker ps                          # the running container
docker logs campus-brew            # nginx access log
curl -I http://localhost:8080/     # response headers (gzip, cache, security)
docker stop campus-brew && docker rm campus-brew
```

---

## Jenkins CI/CD

`Jenkinsfile` is a declarative pipeline with five stages:

1. **Checkout** — pulls this repository and prints the commit being built.
2. **Validate site** — checks `index.html` exists and still contains the real
   content (title, address, email, staff gate). Fails the build if a commit
   breaks the page.
3. **Build Docker image** — `docker build` tagged with the build number and `latest`.
4. **Smoke test container** — starts the image on port 8081, waits for it to
   answer, checks the live HTML over HTTP, then always removes the container.
5. **Publish** — tags the image as `latest` and archives the build files.

### Getting a Jenkins server (needed for the demo)

Jenkins has to be running somewhere. The quickest honest way is Docker on your
own laptop:

```bash
docker run -d --name jenkins -p 8080:8080 -p 50000:50000 \
  -v jenkins_home:/var/jenkins_home \
  -v /var/run/docker.sock:/var/run/docker.sock \
  jenkins/jenkins:lts
docker logs -f jenkins          # copy the first-run admin password
```

Then open http://localhost:8080, paste the password, install the suggested
plugins (plus **Docker Pipeline**), create a **Pipeline** job, and point it at
your GitHub repository — "Pipeline script from SCM", SCM = Git, branch `main`,
script path `Jenkinsfile`. Click **Build Now**.

> If Jenkins runs on port 8080, use `docker compose up` on a different port or
> change the port mapping so the two don't clash.

### What each tool does in this project

| Tool | Where it appears | What it shows |
|------|------------------|---------------|
| **Git / GitHub** | The repository itself, commits, GitHub Pages hosting | Version control of every change to the site |
| **Docker** | `Dockerfile`, `nginx.conf`, `docker-compose.yml` | The site packaged into a portable, reproducible image |
| **Jenkins** | `Jenkinsfile` | Automated build + test + publish on every commit (CI/CD) |
