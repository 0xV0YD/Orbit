package main

import (
	"flag"
	"log"
	"net/http"
	"os"

	"github.com/anthias/prfolders/internal/config"
	"github.com/anthias/prfolders/internal/httpapi"
)

func main() {
	addr := flag.String("addr", ":8080", "listen address")
	rulesFile := flag.String("rules", "", "path to JSON rules file")
	flag.Parse()

	if envPort := os.Getenv("PORT"); envPort != "" && *addr == ":8080" {
		*addr = ":" + envPort
	}

	rules, err := config.LoadRules(*rulesFile)
	if err != nil {
		log.Fatalf("load rules: %v", err)
	}

	srv := httpapi.NewServer(rules)
	log.Printf("prfolders listening on %s", *addr)
	if err := http.ListenAndServe(*addr, srv.Routes()); err != nil {
		log.Fatalf("server stopped: %v", err)
	}
}
