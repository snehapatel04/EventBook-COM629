const { Pool } = require("pg");

const pool = new Pool({
 user: "postgres",
 host: "localhost",
 database: "eventhub",
 password: "**mypassword123**",
 port: 5432
});

module.exports = pool;