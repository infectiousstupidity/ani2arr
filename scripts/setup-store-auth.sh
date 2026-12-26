#!/usr/bin/env bash
# Run locally. Only gh's hidden prompts handle Mozilla credentials.
set +x
set -euo pipefail
unset GH_DEBUG
export GH_HOST=github.com
repo=infectiousstupidity/ani2arr
repo_id=1005526840
owner_id=95038003
project=ani2arr-store-$repo_id
account=chrome-release@$project.iam.gserviceaccount.com

stop() { echo "$*" >&2; exit 1; }
visit() {
  echo "$1"
  if [[ -n ${DISPLAY:-}${WAYLAND_DISPLAY:-} ]] && command -v xdg-open >/dev/null; then
    xdg-open "$1" </dev/null >/dev/null 2>&1 &
  fi
}
case ${1:-} in
  --status) ;;
  '') [[ -t 0 && -t 1 ]] || stop 'Use an interactive terminal, or pass --status.' ;;
  *) stop 'Usage: bash scripts/setup-store-auth.sh [--status]' ;;
esac

# Never send credentials to a fork, a renamed replacement, or an open environment.
gh api "repos/$repo" | jq -e --argjson repo "$repo_id" --argjson owner "$owner_id" \
  '.id == $repo and .owner.id == $owner and .permissions.admin' >/dev/null ||
  stop "Sign in to gh as the administrator of $repo."
for env in chrome firefox; do
  path="repos/$repo/environments/$env"
  gh api "$path" | jq -e '.deployment_branch_policy.custom_branch_policies == true' >/dev/null ||
    stop "Configure deployment restrictions on $env first."
  gh api "$path/deployment-branch-policies" | jq -e '
    .total_count == 2 and ([.branch_policies[] | [.type, .name]] | sort ==
      [["branch", "main"], ["tag", "v*.*.*"]])' >/dev/null ||
    stop "Expected only main and release tags on $env."
done

firefox=$(gh secret list -R "$repo" -e firefox --json name --jq '.[].name')
chrome=$(gh variable list -R "$repo" -e chrome --json name --jq '.[].name')
missing=()
for key in FIREFOX_JWT_ISSUER FIREFOX_JWT_SECRET; do
  if ! grep -Fxq "$key" <<<"$firefox"; then missing+=("$key"); fi
done
cloud_ready=true
for key in GCP_SERVICE_ACCOUNT GCP_WORKLOAD_IDENTITY_PROVIDER; do
  if ! grep -Fxq "$key" <<<"$chrome"; then cloud_ready=false; missing+=("$key"); fi
done
if ! grep -Fxq CHROME_PUBLISHER_ID <<<"$chrome"; then missing+=(CHROME_PUBLISHER_ID); fi
if ((${#missing[@]})); then
  printf 'Missing: %s\n' "${missing[*]}"
else
  echo 'All five GitHub settings exist. Only the rehearsal tests access.'
fi
if [[ ${1:-} == --status ]]; then exit 0; fi

if [[ $(gh api "repos/$repo/branches/main" --jq .protected) == false ]]; then
  read -rp 'Block force pushes and deletion on main? Normal pushes still work. [y/N] ' protect
  if [[ $protect == [yY] ]]; then
    gh api --method POST "repos/$repo/rulesets" --input - --silent <<'JSON'
{"name":"ani2arr main integrity","target":"branch","enforcement":"active",
 "conditions":{"ref_name":{"include":["refs/heads/main"],"exclude":[]}},
 "rules":[{"type":"deletion"},{"type":"non_fast_forward"}]}
JSON
  fi
fi

if [[ ${missing[*]} == *FIREFOX_* ]]; then
  visit https://addons.mozilla.org/developers/addon/api/key/
  for key in "${missing[@]}"; do
    if [[ $key == FIREFOX_* ]]; then
      echo "Paste $key at the hidden GitHub prompt."
      gh secret set "$key" -R "$repo" -e firefox
    fi
  done
fi

if [[ $cloud_ready == false ]]; then
  # Explicit project on every write. No changes to the default project, billing or keys.
  gcloud() { mise exec gcloud@596.0.1 -- gcloud "$@"; }
  login=$(gcloud auth list --format=json | jq -r '.[] | select(.status == "ACTIVE") | .account')
  if [[ -z $login ]]; then
    gcloud auth login --brief
    login=$(gcloud config get-value account)
  fi
  echo "Google account: $login. Dedicated project: $project (no billing setup)."
  read -rp 'Create or resume this project and grant release access? [y/N] ' answer
  [[ $answer == [yY] ]] || stop 'Stopped before Google Cloud changes.'
  existing=$(gcloud projects list --filter="projectId=$project" --format='value(projectId)')
  if [[ -z $existing ]]; then
    gcloud projects create "$project" --name='ani2arr store releases' \
      --labels="ani2arr-repo=$repo_id" --no-enable-cloud-apis
  else
    gcloud projects get-iam-policy "$project" --format=json | jq -e --arg user "user:$login" '
      [.bindings[] | select(.role == "roles/owner") | .members[]] == [$user]' >/dev/null ||
      stop 'Only resume a project owned solely by the selected Google account.'
  fi
  number=$(gcloud projects describe "$project" --format=json | jq -er --arg id "$repo_id" \
    'select(.labels["ani2arr-repo"] == $id and .lifecycleState == "ACTIVE") | .projectNumber')
  [[ $number =~ ^[0-9]+$ ]] || stop 'Unexpected Google Cloud project.'
  cloud() { gcloud --project="$project" "$@"; }
  cloud services enable iam.googleapis.com iamcredentials.googleapis.com \
    cloudresourcemanager.googleapis.com sts.googleapis.com chromewebstore.googleapis.com
  accounts=$(cloud iam service-accounts list --format='value(email)')
  if ! grep -Fxq "$account" <<<"$accounts"; then
    cloud iam service-accounts create chrome-release --display-name='ani2arr Chrome publisher'
  fi

  pool="projects/$number/locations/global/workloadIdentityPools/ani2arr"
  pools=$(cloud iam workload-identity-pools list --location=global --format='value(name)')
  if ! grep -Fxq "$pool" <<<"$pools"; then
    cloud iam workload-identity-pools create ani2arr --location=global
  fi
  providers() {
    cloud iam workload-identity-pools providers "$@" --location=global --workload-identity-pool=ani2arr
  }
  issuer=https://token.actions.githubusercontent.com
  flows="$repo/.github/workflows"
  condition="assertion.repository_id == '$repo_id' && assertion.repository_owner_id == '$owner_id' &&
    assertion.environment == 'chrome' && (
      (assertion.workflow_ref == '$flows/release.yml@' + assertion.ref &&
       assertion.job_workflow_ref == '$flows/release-stores.yml@' + assertion.ref &&
       ((assertion.event_name == 'workflow_dispatch' && assertion.ref == 'refs/heads/main') ||
        (assertion.event_name == 'push' && assertion.ref.startsWith('refs/tags/v') &&
         string(assertion.ref_protected) == 'true'))) ||
      (assertion.workflow_ref == '$flows/release-verify.yml@refs/heads/main' &&
       assertion.event_name in ['schedule', 'workflow_dispatch'] && assertion.ref == 'refs/heads/main'))"
  provider="$pool/providers/github"
  current=$(providers list --format=json)
  if [[ $(jq length <<<"$current") == 0 ]]; then
    providers create-oidc github --issuer-uri="$issuer" --attribute-condition="$condition" \
      --attribute-mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id'
    current=$(providers list --format=json)
  fi
  # Principal sets apply across the whole pool. Refuse extra or changed providers.
  jq -e --arg name "$provider" --arg issuer "$issuer" --arg condition "$condition" '
    length == 1 and (.[0] | .name == $name and .oidc.issuerUri == $issuer and
      .attributeCondition == $condition and .attributeMapping["attribute.repository_id"] == "assertion.repository_id" and
      (.oidc.allowedAudiences // []) == [] and .state == "ACTIVE" and (.disabled | not))' \
    <<<"$current" >/dev/null || stop 'Check the workload identity pool before granting access.'
  for key in GCP_SERVICE_ACCOUNT GCP_WORKLOAD_IDENTITY_PROVIDER; do
    if grep -Fxq "$key" <<<"$chrome"; then
      expected=$account
      if [[ $key == GCP_WORKLOAD_IDENTITY_PROVIDER ]]; then expected=$provider; fi
      [[ $(gh variable get "$key" -R "$repo" -e chrome) == "$expected" ]] ||
        stop "Refusing to replace an existing $key."
    fi
  done
  cloud iam service-accounts add-iam-policy-binding "$account" --condition=None \
    --role=roles/iam.workloadIdentityUser \
    --member="principalSet://iam.googleapis.com/$pool/attribute.repository_id/$repo_id" >/dev/null
  gh variable set GCP_SERVICE_ACCOUNT -R "$repo" -e chrome --body "$account"
  gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER -R "$repo" -e chrome --body "$provider"
fi

if ! grep -Fxq CHROME_PUBLISHER_ID <<<"$chrome"; then
  email=$(gh variable get GCP_SERVICE_ACCOUNT -R "$repo" -e chrome)
  [[ $email == "$account" ]] || stop 'Unexpected service account. Check Chrome settings manually.'
  visit https://chrome.google.com/webstore/devconsole/
  echo "Select the ani2arr publisher. Under Account, link this service account: $email"
  echo 'If a different account is linked, stop. Do not replace it.'
  read -rp 'Once linked, paste the publisher ID from Publisher > Settings: ' publisher
  [[ $publisher =~ ^[a-zA-Z0-9_-]+$ && $publisher != eabpmdcepaidljblhlojckmkmnhdlfcc ]] ||
    stop 'Expected a publisher ID, not the extension ID.'
  gh variable set CHROME_PUBLISHER_ID -R "$repo" -e chrome --body "$publisher"
fi

echo 'Starting the read-only store rehearsal. No tag, release or store upload.'
run=$(gh workflow run release.yml -R "$repo" --ref main -f check_stores=true)
echo "$run"
if [[ $run =~ /actions/runs/([0-9]+)$ ]]; then
  gh run watch "${BASH_REMATCH[1]}" -R "$repo" --compact --exit-status --interval 10
else
  echo "Check https://github.com/$repo/actions/workflows/release.yml for results."
fi
