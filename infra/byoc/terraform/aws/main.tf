terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

variable "vpc_cidr" {
  type    = string
  default = "10.42.0.0/16"
}

resource "aws_vpc" "hyper_byoc" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  tags = {
    Name = "hyper-ai-byoc-vpc"
  }
}

resource "aws_kms_key" "hyper_byok" {
  description             = "HYPER AI PLATFORM Customer-VPC BYOK KMS Key"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

output "vpc_id" {
  value = aws_vpc.hyper_byoc.id
}

output "kms_key_arn" {
  value = aws_kms_key.hyper_byok.arn
}
