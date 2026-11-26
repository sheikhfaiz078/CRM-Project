# Git workflow: desktop and laptop

Repository: https://github.com/sheikhfaiz078/CRM-Project (public)
Branch: `main`
Project folder on each computer: `D:\CRM-Project` (open Claude Code in this folder)

GitHub is the single source of truth. Each computer pulls from it before work
and pushes to it after work. Never copy project files between the computers by hand.

---

## The golden rules

1. **Pull before you start. Push before you leave.** Every session, on every computer.
2. **Finish on one computer before starting on the other.** Do not edit the same files on both.
3. **Never force-push** (`git push --force`) and never run `git reset --hard` or `git clean` unless you are sure.
4. **Never commit secrets.** `crm_app/config/config.php`, `.env` files, keys and passwords stay out of Git.
   The repository is public; anything pushed can be seen by anyone.

---

## Every day

### 1. Before you start working

```powershell
cd D:\CRM-Project
git status
```

If `git status` says **"nothing to commit, working tree clean"**, get the latest changes:

```powershell
git pull --rebase origin main
```

If `git status` shows changed files you have not committed, commit them first (step 2),
then pull. If you are not sure what those changes are, ask Claude Code before pulling.

### 2. After you finish working

```powershell
git status
git add .
git commit -m "Describe what you changed"
git fetch origin
git status
```

If the last `git status` says **"Your branch is ahead of 'origin/main'"**, push:

```powershell
git push origin main
```

If it says **"Your branch and 'origin/main' have diverged"** (the other computer pushed
something you have not pulled yet), integrate first, then push:

```powershell
git pull --rebase origin main
git push origin main
```

### 3. Before switching computers

On the computer you are leaving, run step 2 until `git status` says
**"Your branch is up to date with 'origin/main'"** and **"working tree clean"**.
Then on the other computer run step 1.

---

## Desktop to laptop and back

| Step | Computer | Command |
|---|---|---|
| 1 | Desktop | `git pull --rebase origin main`, then work |
| 2 | Desktop | `git add .` / `git commit -m "..."` / `git push origin main` |
| 3 | Laptop | `git pull --rebase origin main` |
| 4 | Laptop | Work with Claude Code |
| 5 | Laptop | `git add .` / `git commit -m "..."` / `git push origin main` |
| 6 | Desktop | `git pull --rebase origin main` |

---

## First-time setup on the laptop (once)

1. Install Git for Windows: https://git-scm.com/download/win (includes Git Credential Manager).
2. Clone the repository:

   ```powershell
   cd D:\
   git clone https://github.com/sheikhfaiz078/CRM-Project.git
   cd D:\CRM-Project
   ```

3. Set the commit identity for this repository (same as the desktop; the
   no-reply address keeps your real e-mail out of the public history):

   ```powershell
   git config user.name "sheikhfaiz078"
   git config user.email "239421562+sheikhfaiz078@users.noreply.github.com"
   ```

4. The first `git push` opens a browser window: sign in to GitHub there.
   Git Credential Manager remembers it. Never put a password or token in a file.

5. Files that are **not** in GitHub and must be copied separately if the laptop needs them:
   `dist/` (release zips) and `imports/` (product catalogue with dealer prices).

---

## If something goes wrong

- **Merge conflict during `git pull --rebase`:** Git lists the conflicting files and stops.
  Do not delete anything. Ask Claude Code to show the conflict, decide which version to keep,
  then `git add <file>` and `git rebase --continue`. To cancel and go back to how things were:
  `git rebase --abort`.
- **Push rejected ("fetch first" / "non-fast-forward"):** the other computer pushed first.
  Run `git pull --rebase origin main`, then `git push origin main`. Never use `--force`.
- **Committed a secret by mistake:** do not push. If it was already pushed, treat the secret
  as leaked: change the password / regenerate the key first, then clean the history.
