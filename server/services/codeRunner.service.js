const fs = require('fs');
const { exec, execSync } = require('child_process');
const crypto = require('crypto');
const path = require('path');
const os = require('os');

const getPythonBinary = () => {
  try {
    execSync('python3 --version', { stdio: 'ignore' });
    return 'python3';
  } catch (e1) {
    try {
      execSync('python --version', { stdio: 'ignore' });
      return 'python';
    } catch (e2) {
      throw new Error("Python binary not found. Please install Python and ensure it is in your PATH.");
    }
  }
};

const extractFunctionName = (signature) => {
  if (!signature) return "solve";
  const match = signature.match(/def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/);
  return match ? match[1] : "solve";
};

const runPythonCode = (code, testCases, functionSignature) => {
  return new Promise((resolve) => {
    if (!code || !code.trim()) {
      return resolve({
        language: "python",
        results: [],
        summary: { passed: 0, total: testCases.length, timedOut: false, runtimeError: true, syntaxError: true, errorMessage: "Code is empty" }
      });
    }

    let pythonBinary;
    try {
      pythonBinary = getPythonBinary();
    } catch (err) {
      return resolve({
        language: "python",
        results: [],
        summary: { passed: 0, total: testCases.length, timedOut: false, runtimeError: true, syntaxError: false, errorMessage: err.message }
      });
    }

    const functionName = extractFunctionName(functionSignature);
    const runId = crypto.randomBytes(8).toString('hex');
    const tempFilePath = path.join(os.tmpdir(), `interview_${runId}_${Date.now()}.py`);

    const harnessCode = `
import json as _json
import traceback as _traceback
import sys as _sys

# === USER CODE START ===
${code}
# === USER CODE END ===

def _run_tests():
    _test_cases = ${JSON.stringify(testCases)}
    for _i, _tc in enumerate(_test_cases):
        try:
            _raw_input = _tc.get("input")
            try:
                _parsed_input = eval(_raw_input)
                if isinstance(_parsed_input, tuple):
                    _result = ${functionName}(*_parsed_input)
                else:
                    _result = ${functionName}(_parsed_input)
            except Exception:
                _result = ${functionName}(_raw_input)
                
            _expected_str = str(_tc.get("expectedOutput")).strip()
            _actual_str = str(_result).strip()
            
            if _actual_str == _expected_str:
                print(f"PASS|{_actual_str}")
            else:
                print(f"FAIL|{_actual_str}|{_expected_str}")
        except Exception as _e:
            print(f"ERROR|{str(_e)}")

_run_tests()
`;

    try {
      fs.writeFileSync(tempFilePath, harnessCode);
    } catch (err) {
      return resolve({
        language: "python",
        results: [],
        summary: { passed: 0, total: testCases.length, timedOut: false, runtimeError: true, syntaxError: false, errorMessage: "Failed to write temp file: " + err.message }
      });
    }

    exec(`${pythonBinary} "${tempFilePath}"`, { timeout: 5000 }, (error, stdout, stderr) => {
      try {
        if (fs.existsSync(tempFilePath)) {
          fs.unlinkSync(tempFilePath);
        }
      } catch (err) {
        console.error("Cleanup error:", err);
      }

      const results = [];
      let passedCount = 0;
      let timedOut = false;
      let runtimeError = false;
      let syntaxError = false;
      let errorMessage = null;

      if (error && error.killed) {
        timedOut = true;
      }

      const outLines = stdout.trim().split('\n').filter(line => line.trim().length > 0);
      
      if (stderr && outLines.length === 0) {
        syntaxError = true;
        errorMessage = stderr.trim();
        for (let i = 0; i < testCases.length; i++) {
          results.push({
            id: testCases[i].id,
            passed: false,
            input: testCases[i].input,
            expectedOutput: testCases[i].expectedOutput,
            actualOutput: null,
            error: errorMessage,
            timedOut: timedOut
          });
        }
      } else {
        for (let i = 0; i < testCases.length; i++) {
          const tc = testCases[i];
          const line = outLines[i];
          
          if (!line) {
            results.push({
              id: tc.id,
              passed: false,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              actualOutput: null,
              error: timedOut ? "Timeout Exceeded (5s)" : "Execution halted unexpectedly.",
              timedOut: timedOut
            });
            continue;
          }

          if (line.startsWith("PASS|")) {
            const parts = line.split("PASS|");
            results.push({
              id: tc.id,
              passed: true,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              actualOutput: parts[1] || "",
              error: null,
              timedOut: false
            });
            passedCount++;
          } else if (line.startsWith("FAIL|")) {
            const parts = line.substring(5).split("|");
            results.push({
              id: tc.id,
              passed: false,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              actualOutput: parts[0] || "",
              error: null,
              timedOut: false
            });
          } else if (line.startsWith("ERROR|")) {
            const parts = line.split("ERROR|");
            results.push({
              id: tc.id,
              passed: false,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              actualOutput: null,
              error: parts[1] || "Unknown Error",
              timedOut: false
            });
          } else {
            results.push({
              id: tc.id,
              passed: false,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              actualOutput: null,
              error: "Unexpected output: " + line,
              timedOut: false
            });
          }
        }
      }

      resolve({
        language: "python",
        results: results,
        summary: {
          passed: passedCount,
          total: testCases.length,
          timedOut: timedOut,
          runtimeError: runtimeError,
          syntaxError: syntaxError,
          errorMessage: errorMessage
        }
      });
    });
  });
};

const runCode = async (code, language, testCases, functionSignature) => {
  if (language.toLowerCase() !== 'python') {
    return {
      language,
      results: [],
      summary: { passed: 0, total: 0, timedOut: false, runtimeError: true, syntaxError: false, errorMessage: "Only Python is supported." }
    };
  }
  return await runPythonCode(code, testCases, functionSignature);
};

module.exports = {
  runCode
};
