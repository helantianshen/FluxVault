// Package database embeds the SQL migrations shared by the persistent backends.
package database

import "embed"

// Migrations holds the ordered schema migrations.
//
//go:embed migrations/*.sql
var Migrations embed.FS
