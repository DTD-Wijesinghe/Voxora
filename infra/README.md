# AWS infrastructure

The repository currently contains the application Dockerfiles, `docker-compose.aws.yml`, and the Caddy HTTPS configuration. A deployable CDK/Terraform stack is not yet present.

Before production deployment, add infrastructure-as-code for the selected low-cost AWS target, DynamoDB tables/TTL, Secrets Manager, IAM least privilege, HTTPS, logging, alarms, and a rollback path. Validate the target account and instance through an authorized SSH or Systems Manager channel before changing production.

