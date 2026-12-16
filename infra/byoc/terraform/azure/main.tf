terraform {
  required_version = ">= 1.5.0"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 3.90"
    }
  }
}

resource "azurerm_resource_group" "hyper_byoc" {
  name     = "hyper-ai-byoc-rg"
  location = "East US"
}

resource "azurerm_virtual_network" "hyper_byoc" {
  name                = "hyper-ai-byoc-vnet"
  address_space       = ["10.43.0.0/16"]
  location            = azurerm_resource_group.hyper_byoc.location
  resource_group_name = azurerm_resource_group.hyper_byoc.name
}

output "vnet_id" {
  value = azurerm_virtual_network.hyper_byoc.id
}
