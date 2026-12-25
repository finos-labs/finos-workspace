---
title: Choose where files are stored
sidebar_position: 1
---

# Choose where files are stored

The API keeps uploaded files in one place, which you choose with the setting `STORAGE_PROVIDER`. Uploaded files are, for example, documents on a dashboard and the files that users attach to a question. This guide lists the providers, what each one needs, and what to check so that every replica of the API sees the same files. Backend settings come from the environment of the API's container and the worker's, and [Backend settings](../../reference/configuration/backend.mdx) lists each one with its description.

## Choose the provider

| `STORAGE_PROVIDER` | Where the files go | What it needs |
|---|---|---|
| `folder` | A folder on a disk that the API reads and writes. This is the default. | `FOLDER_STORAGE_PATH`, the folder, which is `local_storage` next to the API unless you give another path. `LOCAL_STORAGE_SECRET_KEY`, a secret of at least 32 bytes, which signs the temporary links to files and which the API requires with this provider. |
| `aws` | An S3 bucket, or an S3-compatible service. | `S3_FILE_BUCKET`, the bucket for uploaded files. The access keys `S3_ACCESS_KEY` and `S3_SECRET_KEY`, or none when the container gets AWS credentials from its environment, the way AWS clients find them. `S3_REGION`. For a service other than AWS, `S3_ENDPOINT_URL`. |
| `azure` | A container of an Azure storage account. | `AZURE_STORAGE_CONTAINER` and `AZURE_STORAGE_ACCOUNT`, and either `AZURE_CONNECTION_STRING`, or `AZURE_USE_CLI_AUTH` set to `true` so that the API uses the Azure credentials of its environment. |
| `gcp` | A Google Cloud Storage bucket. | `GCP_STORAGE_BUCKET`, the bucket for uploaded files, which the API requires with this provider. Google credentials from the environment of the API's container, the way Google's client libraries find them. These are the service account key file that `GOOGLE_APPLICATION_CREDENTIALS` names, or, on Google Cloud, the service account of the machine. The account has to read, create and delete objects of the bucket. |

Two more S3 settings are rarely needed. `S3_SIGNATURE_VERSION` is `s3v4` unless a service needs the other value. `S3_VERIFY_SSL` set to `false` stops the client from checking the endpoint's TLS certificate. You should do that only for a test.

The API reads the setting when it starts, so restart the API and the worker after you change it. Files that were uploaded before the change stay where they are. The API looks for a file only in the provider that is configured now. Copy the files to the new place before you switch, or accept that older uploads cannot be opened.

## Share the files between the replicas

With `aws`, `azure` and `gcp`, every replica of the API and the worker connect to the same service, so nothing more is needed.

With `folder`, every replica and the worker must see the same folder. Run the API and the worker with the same volume at `FOLDER_STORAGE_PATH`. Give the volume a storage class that several containers can write to at once. The API writes the files, and the worker removes the files that were never confirmed. If only one of them can write to the folder, uploads or the clean-up fail. When you run one replica on one machine, a plain local volume is enough. Back up the folder together with the database. When a restored database points at missing files, dashboards have widgets that have nothing to show.

## Links to files

The browser opens an uploaded file through a link that carries a signature and an expiry time. The link therefore works for a short time and cannot be guessed. The API builds these links from `SELFURL`, the address at which clients reach the API. Set it to the public address of the API, as [Serve FINOS Workspace over HTTPS](serve-over-https-and-cors.mdx) describes. With the `folder` provider, the signature uses `LOCAL_STORAGE_SECRET_KEY`. If you change the secret, every existing link stops working, but the files are not damaged. With `aws`, `azure` and `gcp` the link is a signed address of the storage service itself. With a Google service account key file, the API signs the link. A machine that has no key file asks Google's IAM service to sign it, so its service account needs the permission `iam.serviceAccounts.signBlob` on itself. The role Service Account Token Creator gives this permission.

## Limit what people upload

The storage provider does not limit the size of what a user uploads. A role does that with its upload limit in gigabytes, which [Create a role](../../features/administration/create-a-role.md) describes. The web app also refuses a single file above the size that [Add files to a dashboard](../../features/widgets/add-files-to-a-dashboard.mdx) names.
