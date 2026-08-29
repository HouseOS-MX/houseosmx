# Put this code into github.com/houseosmx/houseosmx

## Simplest method if Git is installed

1. Download and unzip the House OS v0.1 codebase.
2. Open Terminal / PowerShell inside the unzipped `houseos-v0.1` folder.
3. Run:

```bash
git init
git branch -M main
git remote add origin https://github.com/houseosmx/houseosmx.git
git add .
git commit -m "House OS v0.1 codebase foundation"
git push -u origin main
```

If GitHub asks you to authenticate, use your GitHub login/browser authorization. Do not send access tokens or passwords through ChatGPT.

If the repository already contains a README or initial commit, pull/reconcile that history before force-changing anything. Never use `--force` unless you intentionally want to overwrite repository history.
