import unittest

from ollama_loopback import (
    DEFAULT_LOCAL_OLLAMA_HOST,
    LoopbackEndpointError,
    build_local_ollama_env,
    verify_loopback_ollama_host,
)


class TestOllamaLoopbackGuard(unittest.TestCase):
    def test_accepts_unset_and_strict_loopback_hosts(self) -> None:
        self.assertEqual(verify_loopback_ollama_host(""), DEFAULT_LOCAL_OLLAMA_HOST)
        self.assertEqual(verify_loopback_ollama_host("127.0.0.1:11434"), "http://127.0.0.1:11434")
        self.assertEqual(verify_loopback_ollama_host("http://127.0.0.1:11434"), "http://127.0.0.1:11434")
        self.assertEqual(verify_loopback_ollama_host("http://localhost:11434"), "http://localhost:11434")
        self.assertEqual(verify_loopback_ollama_host("http://[::1]:11434"), "http://[::1]:11434")
        self.assertEqual(verify_loopback_ollama_host("http://[::ffff:127.0.0.1]:11434"), "http://127.0.0.1:11434")

    def test_rejects_remote_lan_wildcard_userinfo_and_mapped_non_loopback(self) -> None:
        bad_hosts = [
            "http://0.0.0.0:11434",
            "http://[::]:11434",
            "http://10.0.0.19:11434",
            "10.0.0.19:11434",
            "https://ollama.com",
            "http://127.0.0.1@evil.example:11434",
            "http://[::ffff:10.0.0.19]:11434",
            "http://127.0.0.1:11434/api/generate",
            "ftp://127.0.0.1:11434",
        ]
        for host in bad_hosts:
            with self.subTest(host=host):
                with self.assertRaises(LoopbackEndpointError):
                    verify_loopback_ollama_host(host)

    def test_strips_secrets_and_proxies_in_child_env(self) -> None:
        env = build_local_ollama_env(
            {
                "PATH": "/usr/bin",
                "OLLAMA_HOST": "127.0.0.1:11434",
                "GITHUB_TOKEN": "ghp_secret",
                "AT_API_KEY": "at_secret",
                "HTTPS_PROXY": "http://10.0.0.210:8888",
                "SSH_AUTH_SOCK": "/tmp/agent.sock",
            }
        )
        self.assertEqual(env["OLLAMA_HOST"], "http://127.0.0.1:11434")
        self.assertEqual(env["NO_PROXY"], "127.0.0.1,localhost,::1")
        for key in ("GITHUB_TOKEN", "AT_API_KEY", "HTTPS_PROXY", "SSH_AUTH_SOCK"):
            self.assertNotIn(key, env)


if __name__ == "__main__":
    unittest.main()
