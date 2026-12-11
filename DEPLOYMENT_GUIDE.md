# Set up AWS for BeyondSure

The local preview runs independently. The following procedure creates paid services when you deploy. The repository includes a validated SAM template. Cloud deployment, certificate issuance, DNS changes and live Supabase configuration are pending.

## 1. Prepare your accounts and hostname

1. Decide which AWS Region will host the API and choose a nearby Supabase Region.
2. Open the AWS console with an IAM Identity Center or IAM deployment role. Enable MFA and configure an AWS CLI profile for this project. Keep root credentials and access keys out of the repository.
3. Choose one of two hostname modes:
   - **Default CloudFront HTTPS hostname (no custom domain required)**: Leave `PublicDomain` and `CertificateArn` empty on the first deploy pass. CloudFront omits `Aliases` and uses `CloudFrontDefaultCertificate: true`, producing a `https://<distribution>.cloudfront.net` URL that you feed back on the second deploy pass.
   - **Custom domain**: Choose a hostname you control, such as `assessment.yourcompany.com`, with access to its DNS records. In **Certificate Manager**, switch to **US East (N. Virginia), us-east-1**, request a public certificate for the exact hostname with DNS validation, add the validation CNAME at your DNS provider, and wait for **Issued** to copy `CertificateArn`. [CloudFront certificate requirements](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html)
4. Select an email address for operational and budget notifications, a monthly USD budget, and the candidate data retention period. The budget supplied to the template monitors account-wide monthly costs. Budget alerts do not cap spend.

## 2. Prepare Supabase

1. Create a separate Supabase PostgreSQL project. In **Connect**, get the direct/session URI for migration and the transaction-pooler URI for the Lambda runtime. Keep SSL enabled. Supabase presents the correct hostname, port and username for your project. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres)
2. From the Hiring Website directory, activate the Python environment. Set `DATABASE_URL` privately to the migration URI and run the following. Enter a unique staff password at the prompt.

```sh
source .venv/bin/activate
python backend/manage.py migrate
python backend/manage.py admin --username recruitment
```

3. Provision a dedicated runtime database role. Grant CONNECT to the hiring database, USAGE on schema hiring, SELECT/INSERT/UPDATE/DELETE on its tables and USAGE/SELECT on its sequences. Grant migration and schema-creation privileges only to your migration role. Keep the hiring schema private.
4. In **AWS Secrets Manager** in the backend Region, choose **Store a new secret → Other type of secret**. Enter a key named `url` and the TLS transaction-pooler URI for the runtime role. Copy the secret ARN. The deployment role needs permission to resolve it. Rotate by updating the secret and refreshing the Lambda configuration.
5. Check the project’s pooler client/backend limits and database compute capacity. Reserve headroom for administration. The template defaults to one pool connection per Lambda environment and 40 reserved Lambda executions. Confirm account concurrency, API throttling and Supabase limits before choosing final values.

## 3. Build and deploy when authorised

Install AWS CLI v2, SAM CLI, Docker for container builds, and Node/npm. Authenticate the deployment profile. Build the web assets and the Lambda Linux package:

```sh
aws sts get-caller-identity
npm --prefix frontend ci
npm --prefix frontend run build
sam validate --lint --template-file infra/template.yaml
sam build --use-container --template-file infra/template.yaml
sam deploy --guided --template-file .aws-sam/build/template.yaml
```

Use stack name `beyondsure-hiring`, your chosen backend Region and the template parameters **PublicDomain** (optional), **CertificateArn** (optional), **DatabaseSecretArn**, **AlertEmail**, **MonthlyBudgetUSD**, **MaxConcurrency** and **RetentionDays**. Review the changeset and SAM-generated IAM permissions before confirming. [AWS SAM build workflow](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/using-sam-cli-build.html)

### Two-pass deployment for the default CloudFront hostname

Because SAM’s `AWS::Serverless::HttpApi` references the `Backend` Lambda integration and the CloudFront `Delivery` distribution references `Api`, having `Backend` read `Delivery.DomainName` directly would create a CloudFormation dependency cycle (`Backend -> Delivery -> Api -> Backend`). When deploying without a custom domain, run two passes:

1. **Pass 1 (create the CloudFront distribution with a temporary origin)**: Deploy with `PublicDomain=""` (which sets a temporary `https://pending.invalid` `PUBLIC_ORIGIN`) and `CertificateArn=""`. CloudFront omits `Aliases` and uses `CloudFrontDefaultCertificate: true`.
2. Read the generated **CloudFrontDomain** output from the stack (for example, `d123456abcdef8.cloudfront.net`).
3. **Pass 2 (bind the live origin)**: Redeploy the same build with `PublicDomain=<CloudFrontDomain>` and `CertificateArn=""`. CloudFront remains in default-certificate mode without `Aliases`, while Lambda `PUBLIC_ORIGIN` and the **Website** output update to `https://<CloudFrontDomain>`.
4. Verify both the **Website** stack output and the Lambda `PUBLIC_ORIGIN` environment variable match `https://<CloudFrontDomain>` before generating any invitations.

## 4. Connect the domain and upload the frontend

1. In CloudFormation, open the stack **Outputs**. Copy **AssetBucket**, **CloudFrontDomain** and **Website**.
2. Upload the build using the actual bucket value:

```sh
aws s3 sync frontend/dist/ s3://YOUR-ASSET-BUCKET/ --cache-control no-store
```

3. If using a custom domain, point the assessment hostname to **CloudFrontDomain** using a CNAME or Route 53 alias record at your DNS provider and leave the ACM validation record in place. In default-hostname mode, no DNS changes are needed. Confirm the SNS subscription delivered to the alert mailbox.
4. Visit the live HTTPS **Website** URL and `/api/health`. Sign in at `/admin`, verify the **Website** output and Lambda `PUBLIC_ORIGIN` match the live origin, generate a single disposable/synthetic invitation, verify its link domain, and complete both rounds using a physical camera and microphone (or confirm and revoke the disposable invitation). Check same-browser resume, competing starts, review flags, sound counts, final lockout, exports and staff grading.
5. Exercise the staging deployment with authorised synthetic users. Compare CloudWatch API latency/errors, Lambda throttles/errors, database and submission failures against Supabase connection/CPU metrics. Verify the scheduled deadline reconciliation and backup/restore arrangements. The supplied local k6 numbers characterize the local host.
6. Once accepted, import the real candidate CSV and give the downloaded invitation CSV to the email team. Each recipient’s URL opens their personalised homepage. Start Assessment consumes the invitation after acknowledgement and device verification.

## Environment

| Variable | Value |
| --- | --- |
| DATABASE_URL | Local socket URI in development, TLS Supabase transaction-pooler URI for Lambda |
| PUBLIC_ORIGIN | Exact scheme and hostname used by candidates |
| ENVIRONMENT | local for local-only HTTP cookies, production in Lambda |
| DB_POOL_SIZE | Local concurrency setting, 1 per Lambda environment by default |
| RETENTION_DAYS | Retention interval, default 180 |
| BOOTSTRAP_PASSWORD | Optional one-time administrative provisioning input. The CLI otherwise prompts privately. |

The template provisions S3 with private origin access, CloudFront, API Gateway HTTP API, Lambda, scheduled reconciliation, alarm notifications and budget monitoring. Check the CloudFormation outputs after deployment. Use account-specific security, privacy and hiring approvals before the first real campaign.

