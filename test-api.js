const http = require('http');

const testRegister = async () => {
    const data = JSON.stringify({ name: "Jane Doe", email: `test${Date.now()}@example.com`, password: "password123" });
    const options = {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/register',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }
    };
    
    return new Promise((resolve) => {
        const req = http.request(options, (res) => {
            let body = '';
            res.on('data', d => body += d);
            res.on('end', () => resolve({ status: res.statusCode, body, email: JSON.parse(data).email }));
        });
        req.on('error', (e) => resolve({ error: e.message }));
        req.write(data);
        req.end();
    });
};

const testLogin = async (email) => {
    const data = JSON.stringify({ email, password: "password123" });
    const options = {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/login',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }
    };
    return new Promise((resolve) => {
        const req = http.request(options, (res) => {
            let body = '';
            res.on('data', d => body += d);
            res.on('end', () => resolve({ status: res.statusCode, body }));
        });
        req.on('error', (e) => resolve({ error: e.message }));
        req.write(data);
        req.end();
    });
}

const run = async () => {
    console.log("Testing Registration...");
    const regRes = await testRegister();
    if (regRes.error) {
        console.error("Error connecting to server. Is it running? Error:", regRes.error);
        return;
    }
    console.log("Reg Status:", regRes.status, "Body:", regRes.body);
    
    if (regRes.status === 201) {
        console.log("\nTesting Login...");
        const logRes = await testLogin(regRes.email);
        console.log("Login Status:", logRes.status, "Body:", logRes.body);
    } else {
        console.log("Registration failed, skipping login test.");
    }
}

run();
